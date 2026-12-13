import { json, readJson } from "../../../../lib/auth.js";
import { visibleProject, cleanText } from "../../../../lib/team.js";
import { documentAccess, shape } from "../../../../lib/documents.js";

export async function onRequestGet({ env, data, params }) {
  const access = await documentAccess(env, params.id, data.user);
  if (!access) return json({ error: "Document not found." }, 404);
  const owner = await env.DB.prepare("SELECT name FROM users WHERE id = ?").bind(access.doc.owner_id).first();
  const project = access.doc.project_id ? await env.DB.prepare("SELECT id, title FROM projects WHERE id = ?").bind(access.doc.project_id).first() : null;
  return json({ document: shape(access.doc, { role: access.role, ownerName: owner && owner.name, project }) });
}

// Rename (any collaborator, also used to keep the list fresh); move to a project (owner only)
export async function onRequestPatch({ request, env, data, params }) {
  const access = await documentAccess(env, params.id, data.user);
  if (!access) return json({ error: "Document not found." }, 404);
  const body = (await readJson(request)) || {};
  const sets = ["updated_at = ?", "last_edited_by = ?"];
  const values = [Date.now(), data.user.id];
  if (body.title !== undefined) {
    sets.push("title = ?");
    values.push(cleanText(body.title, 200) || "Untitled");
  }
  if (body.projectId !== undefined) {
    if (access.role !== "owner") return json({ error: "Only the owner can move this document." }, 403);
    let projectId = null;
    if (body.projectId) {
      const p = await visibleProject(env, body.projectId, data.user);
      if (!p || p.role !== "owner") return json({ error: "Pick one of your projects." }, 400);
      projectId = p.project.id;
    }
    sets.push("project_id = ?");
    values.push(projectId);
  }
  await env.DB.prepare(`UPDATE documents SET ${sets.join(", ")} WHERE id = ?`).bind(...values, access.doc.id).run();
  return json({ ok: true });
}

export async function onRequestDelete({ env, data, params }) {
  const access = await documentAccess(env, params.id, data.user);
  if (!access) return json({ error: "Document not found." }, 404);
  if (access.role !== "owner") return json({ error: "Only the owner can delete this document." }, 403);
  await env.DB.prepare("DELETE FROM documents WHERE id = ?").bind(access.doc.id).run();
  return json({ ok: true });
}
