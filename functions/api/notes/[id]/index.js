// Rename a note (anyone on the project) or delete it (its author or the project owner)
import { json, readJson } from "../../../../lib/auth.js";
import { documentAccess } from "../../../../lib/documents.js";
import { cleanText } from "../../../../lib/team.js";

export async function noteAccess(env, id, user) {
  const access = await documentAccess(env, String(id || ""), user);
  return access && String(access.doc.template).startsWith("note-") ? access : null;
}

export async function onRequestGet({ env, data, params }) {
  const access = await noteAccess(env, params.id, data.user);
  if (!access) return json({ error: "Note not found." }, 404);
  const d = access.doc;
  return json({ note: { id: d.id, title: d.title, kind: d.template.slice(5), projectId: d.project_id, updatedAt: d.updated_at } });
}

export async function onRequestPatch({ request, env, data, params }) {
  const access = await noteAccess(env, params.id, data.user);
  if (!access) return json({ error: "Note not found." }, 404);
  const body = (await readJson(request)) || {};
  const sets = ["updated_at = ?", "last_edited_by = ?"];
  const values = [Date.now(), data.user.id];
  if (typeof body.title === "string") { sets.push("title = ?"); values.push(cleanText(body.title, 120) || "Untitled note"); }
  await env.DB.prepare(`UPDATE documents SET ${sets.join(", ")} WHERE id = ?`).bind(...values, access.doc.id).run();
  return json({ ok: true });
}

export async function onRequestDelete({ env, data, params }) {
  const access = await noteAccess(env, params.id, data.user);
  if (!access) return json({ error: "Note not found." }, 404);
  const project = await env.DB.prepare("SELECT owner_id FROM projects WHERE id = ?").bind(access.doc.project_id).first();
  if (access.doc.owner_id !== data.user.id && (!project || project.owner_id !== data.user.id)) return json({ error: "Only the note's author or the project owner can delete it." }, 403);
  await env.DB.prepare("DELETE FROM documents WHERE id = ?").bind(access.doc.id).run();
  return json({ ok: true });
}
