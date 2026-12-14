// Kowari collaboration server: one Durable Object per document.
// Syncs edits between everyone in the document (Yjs over WebSocket), stores the document,
// and keeps an edit history: who edited, when, and saved versions that can be viewed or restored.
//
// It has no public route. The Kowari app (Pages) checks the user's access, then forwards the
// request here through a Durable Object binding with the user's identity in trusted headers.
import { YServer } from "y-partyserver";
import * as Y from "yjs";
import { removeAwarenessStates } from "y-protocols/awareness";
import { readContent, readFiles, applyEdit, headings, wordCount as countWords } from "./content.js";
import { readSheets, cellCount, isWorkbook } from "./sheets.js";

const SESSION_GAP_MS = 5 * 60 * 1000; // edits closer together than this belong to one session
const MAX_VERSIONS = 100;
const CHUNK = 1_000_000; // SQLite rows are capped at 2 MB, so large documents are stored in chunks

function userFromHeaders(headers) {
  const id = headers.get("x-kowari-user-id");
  if (!id) return null;
  return {
    id,
    name: decodeURIComponent(headers.get("x-kowari-user-name") || "Someone"),
    readOnly: headers.get("x-kowari-read-only") === "1",
  };
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// For a spreadsheet, the "words" figure in its history is its number of filled cells
function wordCount(doc) {
  if (isWorkbook(doc)) return cellCount(doc);
  const text = doc.getXmlFragment("default").toString();
  return (text.replace(/<[^>]+>/g, " ").match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
}

export class DocumentRoom extends YServer {
  static options = { hibernate: true };
  static callbackOptions = { debounceWait: 2000, debounceMaxWait: 10000 };

  sql(query, ...params) {
    return this.ctx.storage.sql.exec(query, ...params);
  }

  async onStart() {
    this.sql(`CREATE TABLE IF NOT EXISTS doc_chunks (idx INTEGER PRIMARY KEY, data BLOB NOT NULL)`);
    this.sql(`CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, user_name TEXT NOT NULL,
      started_at INTEGER NOT NULL, ended_at INTEGER NOT NULL, edits INTEGER NOT NULL DEFAULT 0,
      words_before INTEGER, words_after INTEGER, note TEXT)`);
    this.sql(`CREATE TABLE IF NOT EXISTS versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, created_at INTEGER NOT NULL, words INTEGER NOT NULL,
      label TEXT NOT NULL, authors TEXT NOT NULL)`);
    this.sql(`CREATE TABLE IF NOT EXISTS version_chunks (version_id INTEGER NOT NULL, idx INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (version_id, idx))`);
    this.sql(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)`);
    // The room name arrives in a header from the Pages app; keep it so the room still knows
    // its name after waking from hibernation (PartyServer reads this record as a fallback)
    if ((await this.ctx.storage.get("__ps_name")) !== this.name) await this.ctx.storage.put("__ps_name", this.name);
    await super.onStart();

    // Attribute every change to the person whose connection sent it
    this.document.on("update", (_update, origin) => {
      const user = origin && typeof origin === "object" && origin.state ? origin.state.user : null;
      if (user) this.recordEdit(user);
    });
  }

  readBlob(table, where, ...params) {
    const rows = [...this.sql(`SELECT data FROM ${table} WHERE ${where} ORDER BY idx`, ...params)];
    if (!rows.length) return null;
    const parts = rows.map((r) => new Uint8Array(r.data));
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let offset = 0;
    for (const p of parts) {
      out.set(p, offset);
      offset += p.length;
    }
    return out;
  }

  writeBlob(table, keyColumns, keyValues, data) {
    this.sql(`DELETE FROM ${table} WHERE ${keyColumns.map((c) => `${c} = ?`).join(" AND ") || "1 = 1"}`, ...keyValues);
    for (let i = 0, idx = 0; i < data.length || idx === 0; i += CHUNK, idx++) {
      const cols = [...keyColumns, "idx", "data"];
      this.sql(`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...keyValues, idx, data.slice(i, i + CHUNK));
      if (data.length === 0) break;
    }
  }

  async onLoad() {
    const state = this.readBlob("doc_chunks", "1 = 1");
    if (!state) return;
    const doc = new Y.Doc();
    Y.applyUpdate(doc, state);
    return doc;
  }

  async onSave() {
    this.writeBlob("doc_chunks", [], [], Y.encodeStateAsUpdate(this.document));
  }

  recordEdit(user) {
    const now = Date.now();
    const last = [...this.sql(`SELECT id, ended_at FROM sessions WHERE user_id = ? ORDER BY id DESC LIMIT 1`, user.id)][0];
    if (last && now - last.ended_at < SESSION_GAP_MS) {
      this.sql(`UPDATE sessions SET ended_at = ?, edits = edits + 1 WHERE id = ?`, now, last.id);
    } else {
      this.sql(`INSERT INTO sessions (user_id, user_name, started_at, ended_at, edits, words_before) VALUES (?, ?, ?, ?, 1, ?)`, user.id, user.name, now, now, this.lastWordCount());
    }
    this.sql(`INSERT INTO meta (key, value) VALUES ('dirty', '1') ON CONFLICT(key) DO UPDATE SET value = '1'`);
    // Close sessions and save a version once everyone has paused
    this.ctx.storage.setAlarm(now + SESSION_GAP_MS);
  }

  lastWordCount() {
    const v = [...this.sql(`SELECT words FROM versions ORDER BY id DESC LIMIT 1`)][0];
    return v ? v.words : 0;
  }

  // Called by the alarm after a pause in editing, and before a restore
  saveVersion(label) {
    const dirty = [...this.sql(`SELECT value FROM meta WHERE key = 'dirty'`)][0];
    if (!dirty || dirty.value !== "1") return null;
    const words = wordCount(this.document);
    const since = [...this.sql(`SELECT created_at FROM versions ORDER BY id DESC LIMIT 1`)][0];
    const authors = [...this.sql(`SELECT DISTINCT user_name FROM sessions WHERE ended_at > ?`, since ? since.created_at : 0)].map((r) => r.user_name);
    const now = Date.now();
    const id = [...this.sql(`INSERT INTO versions (created_at, words, label, authors) VALUES (?, ?, ?, ?) RETURNING id`, now, words, label, JSON.stringify(authors))][0].id;
    this.writeBlob("version_chunks", ["version_id"], [id], Y.encodeStateAsUpdate(this.document));
    this.sql(`UPDATE sessions SET words_after = ? WHERE words_after IS NULL`, words);
    this.sql(`UPDATE meta SET value = '0' WHERE key = 'dirty'`);
    // Keep the most recent versions
    const old = [...this.sql(`SELECT id FROM versions ORDER BY id DESC LIMIT -1 OFFSET ?`, MAX_VERSIONS)];
    for (const o of old) {
      this.sql(`DELETE FROM version_chunks WHERE version_id = ?`, o.id);
      this.sql(`DELETE FROM versions WHERE id = ?`, o.id);
    }
    return id;
  }

  async alarm() {
    this.saveVersion("Autosaved after editing");
  }

  onConnect(conn, ctx) {
    const user = userFromHeaders(ctx.request.headers);
    if (!user) {
      conn.close(1008, "Not allowed");
      return;
    }
    conn.setState({ user });
    this.forgetGhosts(conn);
    super.onConnect(conn, ctx);
  }

  // Cursors and selections ("awareness") of people whose connection ended without a clean close (a phone losing
  // signal, a laptop lid closed) would otherwise stay forever: the room has no timeout of its own. Before a new
  // person gets the list, drop every entry no open connection owns.
  forgetGhosts(joining) {
    const awareness = this.document.awareness;
    const owned = new Set();
    for (const c of this.getConnections()) {
      if (c === joining) continue;
      for (const id of (c.state && c.state.__ypsAwarenessIds) || []) owned.add(id);
    }
    const ghosts = [...awareness.getStates().keys()].filter((id) => id !== awareness.clientID && !owned.has(id));
    if (ghosts.length) removeAwarenessStates(awareness, ghosts, null); // origin null: broadcast to everyone
  }

  isReadOnly(conn) {
    return !conn.state || !conn.state.user || conn.state.user.readOnly;
  }

  // Internal HTTP API (only reachable through the Pages app's binding)
  async onRequest(request) {
    const url = new URL(request.url);
    const user = userFromHeaders(request.headers);
    if (!user) return json({ error: "Not allowed" }, 403);
    const path = url.pathname.replace(/^.*\/__api/, "");

    if (request.method === "GET" && path === "/history") {
      const sessions = [...this.sql(`SELECT id, user_id, user_name, started_at, ended_at, edits, words_before, words_after, note FROM sessions ORDER BY id DESC LIMIT 200`)];
      const versions = [...this.sql(`SELECT id, created_at, words, label, authors FROM versions ORDER BY id DESC`)].map((v) => ({ ...v, authors: JSON.parse(v.authors) }));
      return json({ sessions, versions, words: wordCount(this.document) });
    }

    // Binary Yjs state of the current document or of a saved version (for export and previews)
    const versionMatch = path.match(/^\/version\/(\d+)$/);
    if (request.method === "GET" && (path === "/state" || versionMatch)) {
      const data = versionMatch ? this.readBlob("version_chunks", "version_id = ?", Number(versionMatch[1])) : Y.encodeStateAsUpdate(this.document);
      if (!data) return json({ error: "Version not found" }, 404);
      return new Response(data, { headers: { "Content-Type": "application/octet-stream" } });
    }

    if (request.method === "POST" && path === "/save-version") {
      this.sql(`INSERT INTO meta (key, value) VALUES ('dirty', '1') ON CONFLICT(key) DO UPDATE SET value = '1'`);
      const body = await request.json().catch(() => ({}));
      const label = typeof body.label === "string" && body.label.trim() ? body.label.trim().slice(0, 80) : `Saved by ${user.name}`;
      return json({ ok: true, id: this.saveVersion(label) });
    }

    const restoreMatch = path.match(/^\/restore\/(\d+)$/);
    if (request.method === "POST" && restoreMatch) {
      if (user.readOnly) return json({ error: "You can't edit this document." }, 403);
      const restored = [...this.sql(`SELECT label FROM versions WHERE id = ?`, Number(restoreMatch[1]))][0];
      if (!restored) return json({ error: "Version not found" }, 404);
      // Keep the current text as a version first, so a restore can itself be undone
      this.sql(`INSERT INTO meta (key, value) VALUES ('dirty', '1') ON CONFLICT(key) DO UPDATE SET value = '1'`);
      this.saveVersion("Before restoring an earlier version");
      // The person restoring applies the old content through their editor (a normal, synced edit);
      // here we keep a copy of the current text and record who restored what
      const now = Date.now();
      this.sql(`INSERT INTO sessions (user_id, user_name, started_at, ended_at, edits, note) VALUES (?, ?, ?, ?, 0, ?)`, user.id, user.name, now, now, `Restored the version “${restored ? restored.label : "earlier version"}”`);
      return json({ ok: true });
    }

    // Content as ProseMirror JSON, for agents reading the document
    if (request.method === "GET" && path === "/content") {
      const meta = this.document.getMap("meta");
      const sheets = readSheets(this.document);
      if (sheets) return json({ initialized: Boolean(meta.get("initialized")), meta: meta.toJSON(), sheets, cells: cellCount(this.document) });
      return json({ initialized: Boolean(meta.get("initialized")), meta: meta.toJSON(), content: readContent(this.document), files: readFiles(this.document), headings: headings(this.document), words: countWords(this.document) });
    }

    // Edits from an agent: { meta?, edits: [{ op, nodes, heading, level, find, replace, all }] }.
    // Applied through the live document, so open editors update at once and the edit is attributed.
    if (request.method === "POST" && path === "/apply") {
      if (user.readOnly) return json({ error: "You can't edit this document." }, 403);
      const body = await request.json().catch(() => ({}));
      const edits = Array.isArray(body.edits) ? body.edits.slice(0, 20) : [];
      // Anything that removes text first keeps a version to go back to
      if (edits.some((e) => ["replace", "section_replace", "replace_text", "set_file", "delete_file", "sheet_cells", "sheet_clear", "sheet_delete", "sheet_rows", "sheet_format"].includes(e.op))) {
        this.sql(`INSERT INTO meta (key, value) VALUES ('dirty', '1') ON CONFLICT(key) DO UPDATE SET value = '1'`);
        this.saveVersion(`Before ${user.name} edited`);
      }
      const results = [];
      const origin = { state: { user } };
      this.document.transact(() => {
        const meta = this.document.getMap("meta");
        for (const [key, value] of Object.entries(body.meta && typeof body.meta === "object" ? body.meta : {})) meta.set(key, value);
        for (const edit of edits) {
          const result = applyEdit(this.document, edit);
          results.push(result);
          if (result.error) break;
        }
      }, origin);
      const failed = results.find((r) => r.error);
      const extra = isWorkbook(this.document) ? { cells: cellCount(this.document) } : { headings: headings(this.document), words: countWords(this.document) };
      return json({ ok: !failed, results, ...extra, ...(failed ? { error: failed.error } : {}) }, failed ? 422 : 200);
    }

    return json({ error: "Not found" }, 404);
  }
}

// The Worker itself only exists to host the Durable Object; it answers nothing publicly.
export default {
  async fetch() {
    return new Response("Not found", { status: 404 });
  },
};
