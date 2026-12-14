// A stand-in for the kowari-collab Durable Object: the same content code (collab/content.js) on a real
// Y.Doc per document, behind the internal HTTP paths the Pages app uses.
import * as Y from "../../collab/node_modules/yjs/dist/yjs.mjs";
import { readContent, readFiles, applyEdit, headings, wordCount } from "../../collab/content.js";
import { readSheets, cellCount, isWorkbook } from "../../collab/sheets.js";

export function fakeRooms() {
  const docs = new Map();
  const edits = [];
  const doc = (id) => {
    if (!docs.has(id)) docs.set(id, new Y.Doc());
    return docs.get(id);
  };
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const DOCS = {
    idFromName: (name) => name,
    get: (id) => ({
      async fetch(request) {
        const url = new URL(request.url);
        const path = url.pathname.replace(/^.*\/__api/, "");
        const ydoc = doc(id);
        const user = { id: request.headers.get("x-kowari-user-id"), name: decodeURIComponent(request.headers.get("x-kowari-user-name") || "") };
        if (path === "/content") {
          const meta = ydoc.getMap("meta");
          const sheets = readSheets(ydoc);
          if (sheets) return reply({ initialized: Boolean(meta.get("initialized")), meta: meta.toJSON(), sheets, cells: cellCount(ydoc) });
          return reply({ initialized: Boolean(meta.get("initialized")), meta: meta.toJSON(), content: readContent(ydoc), files: readFiles(ydoc), headings: headings(ydoc), words: wordCount(ydoc) });
        }
        if (path === "/apply") {
          const body = await request.json();
          const results = [];
          ydoc.transact(() => {
            for (const [k, v] of Object.entries(body.meta || {})) ydoc.getMap("meta").set(k, v);
            for (const e of body.edits || []) {
              const r = applyEdit(ydoc, e);
              results.push(r);
              if (r.error) break;
            }
          });
          edits.push({ id, user, body });
          const failed = results.find((r) => r.error);
          const extra = isWorkbook(ydoc) ? { cells: cellCount(ydoc) } : { headings: headings(ydoc), words: wordCount(ydoc) };
          return reply({ ok: !failed, results, ...extra, ...(failed ? { error: failed.error } : {}) }, failed ? 422 : 200);
        }
        if (path === "/save-version") return reply({ ok: true, id: 1 });
        if (path === "/history") return reply({ sessions: [], versions: [] });
        return reply({ error: "Not found" }, 404);
      },
    }),
  };
  return { DOCS, docs, edits, content: (id) => readContent(doc(id)), doc };
}
