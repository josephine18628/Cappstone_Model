import { json, readJson } from "../../../../lib/auth.js";
import { documentAccess, toRoom } from "../../../../lib/documents.js";

export async function onRequestPost({ request, env, data, params }) {
  const access = await documentAccess(env, params.id, data.user);
  if (!access) return json({ error: "Document not found." }, 404);
  const body = (await readJson(request)) || {};
  if (!Number.isInteger(body.version)) return json({ error: "Pick a version." }, 400);
  const res = await toRoom(env, new Request(request.url, { method: "POST", headers: request.headers }), access.doc.id, data.user, `/__api/restore/${body.version}`);
  if (res.ok) await env.DB.prepare("UPDATE documents SET updated_at = ?, last_edited_by = ? WHERE id = ?").bind(Date.now(), data.user.id, access.doc.id).run();
  return res;
}
