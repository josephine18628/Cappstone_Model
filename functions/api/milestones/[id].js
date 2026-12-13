import { json, readJson } from "../../../lib/auth.js";
import { milestoneAccess, projectPeople, readFields } from "../../../lib/milestones.js";

export async function onRequestPatch({ request, env, data, params }) {
  const access = await milestoneAccess(env, params.id, data.user);
  if (!access) return json({ error: "Milestone not found." }, 404);
  const { fields, error } = readFields((await readJson(request)) || {}, await projectPeople(env, access.project));
  if (error) return json({ error }, 400);
  if (fields.title === "") return json({ error: "Give the milestone a title.", field: "title" }, 400);
  if (fields.status) fields.completed_at = fields.status === "done" ? access.milestone.completed_at || Date.now() : null;
  const keys = Object.keys(fields);
  if (!keys.length) return json({ ok: true });
  await env.DB.prepare(`UPDATE milestones SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`)
    .bind(...keys.map((k) => fields[k]), Date.now(), access.milestone.id).run();
  return json({ ok: true });
}

// The project owner or whoever created the milestone can delete it
export async function onRequestDelete({ env, data, params }) {
  const access = await milestoneAccess(env, params.id, data.user);
  if (!access) return json({ error: "Milestone not found." }, 404);
  if (access.role !== "owner" && access.milestone.created_by !== data.user.id) return json({ error: "Only the project owner can delete this milestone." }, 403);
  await env.DB.prepare("DELETE FROM milestones WHERE id = ?").bind(access.milestone.id).run();
  return json({ ok: true });
}
