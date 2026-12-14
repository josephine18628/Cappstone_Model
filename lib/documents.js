// Documents: owned by one person, optionally shared with a project's team.
import { visibleProject } from "./team.js";

import { SHEET_TEMPLATES, isSheet } from "./sheets/templates.js";

export const TEMPLATES = ["blank", "ashesi", "proposal", "latex-ashesi", "latex-ieee", "latex-article", ...Object.keys(SHEET_TEMPLATES)];
export const isLatex = (template) => String(template || "").startsWith("latex-");
export { isSheet };
// Where a document opens
export const editorPath = (template) => (isLatex(template) ? "/tex" : isSheet(template) ? "/sheet" : "/doc");

// Owner, or a teammate assigned to the document's project
export async function documentAccess(env, docId, user) {
  const doc = await env.DB.prepare("SELECT * FROM documents WHERE id = ?").bind(docId).first();
  if (!doc) return null;
  if (doc.owner_id === user.id) return { doc, role: "owner" };
  if (doc.project_id && (await visibleProject(env, doc.project_id, user))) return { doc, role: "editor" };
  return null;
}

// Forward a request to the document's Durable Object with the user's identity in trusted headers.
// Headers the browser sent with the same names are replaced, so they can't be spoofed.
// `body` (a string) replaces the request's own body, for requests made on the server (agents).
export function toRoom(env, request, docId, user, path, body) {
  const stub = env.DOCS.get(env.DOCS.idFromName(docId));
  const url = new URL(request.url);
  url.pathname = `/parties/document-room/${docId}${path || ""}`;
  const headers = new Headers(request.headers);
  for (const h of [...headers.keys()]) if (h.startsWith("x-kowari-") || h.startsWith("x-partykit-")) headers.delete(h);
  headers.set("x-partykit-room", docId);
  headers.set("x-kowari-user-id", user.id);
  headers.set("x-kowari-user-name", encodeURIComponent(user.name));
  return stub.fetch(new Request(url, { method: request.method, headers, body: ["GET", "HEAD"].includes(request.method) ? undefined : body !== undefined ? body : request.body }));
}

export const shape = (d, extra = {}) => ({
  id: d.id, title: d.title, template: d.template, projectId: d.project_id, createdAt: d.created_at, updatedAt: d.updated_at,
  seed: d.seed ? JSON.parse(d.seed) : null, ...extra,
});
