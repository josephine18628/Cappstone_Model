// Saved papers and collections, scoped to one user.
import { parsePaperId, resolve } from "./papers/index.js";

const SNAPSHOT_FIELDS = ["id", "title", "authors", "year", "date", "venue", "abstract", "doi", "arxivId", "pmcid", "citations", "url", "sourceLabels", "isOpenAccess"];

function snapshot(paper) {
  const s = {};
  for (const f of SNAPSHOT_FIELDS) if (paper[f] !== undefined) s[f] = paper[f];
  if (s.abstract && s.abstract.length > 1200) s.abstract = s.abstract.slice(0, 1200).replace(/\s+\S*$/, "") + "…";
  if (s.authors) s.authors = s.authors.slice(0, 25);
  return s;
}

// Store our own copy of the paper's metadata, looked up server-side so it can't be spoofed
export async function ensurePaper(env, id) {
  const parsed = parsePaperId(id);
  if (!parsed) return null;
  const existing = await env.DB.prepare("SELECT id FROM papers WHERE id = ? AND updated_at > ?").bind(id, Date.now() - 7 * 86400000).first();
  if (existing) return existing.id;
  const paper = await resolve(parsed, env);
  if (!paper) return null;
  await env.DB.prepare("INSERT INTO papers (id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at")
    .bind(paper.id, JSON.stringify(snapshot(paper)), Date.now())
    .run();
  return paper.id;
}

export async function ownsCollection(env, userId, collectionId) {
  return !!(await env.DB.prepare("SELECT 1 FROM collections WHERE id = ? AND user_id = ?").bind(collectionId, userId).first());
}

export function cleanName(value, max) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}
