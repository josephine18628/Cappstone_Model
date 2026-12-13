import { json, readJson } from "../../../../lib/auth.js";
import { STAGES, cleanText, cleanBlock } from "../../../../lib/team.js";

async function ownProject(env, id, userId) {
  return env.DB.prepare("SELECT * FROM projects WHERE id = ? AND owner_id = ?").bind(id, userId).first();
}

export async function onRequestPatch({ request, env, data, params }) {
  const project = await ownProject(env, params.id, data.user.id);
  if (!project) return json({ error: "Project not found." }, 404);
  const body = (await readJson(request)) || {};
  const title = body.title !== undefined ? cleanText(body.title, 140) : project.title;
  if (!title) return json({ error: "Give the project a title.", field: "title" }, 400);
  const description = body.description !== undefined ? cleanBlock(body.description, 2000) : project.description;
  const stage = STAGES.includes(body.stage) ? body.stage : project.stage;
  await env.DB.prepare("UPDATE projects SET title = ?, description = ?, stage = ?, updated_at = ? WHERE id = ?").bind(title, description, stage, Date.now(), project.id).run();
  return json({ ok: true });
}

export async function onRequestDelete({ env, data, params }) {
  const project = await ownProject(env, params.id, data.user.id);
  if (!project) return json({ error: "Project not found." }, 404);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM project_members WHERE project_id = ?").bind(project.id),
    env.DB.prepare("DELETE FROM projects WHERE id = ?").bind(project.id),
  ]);
  return json({ ok: true });
}
