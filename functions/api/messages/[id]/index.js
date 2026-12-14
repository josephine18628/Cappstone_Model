// Edit your own message, or delete it (the project owner can delete any message)
import { json, readJson } from "../../../../lib/auth.js";
import { visibleProject } from "../../../../lib/team.js";
import { projectPeople } from "../../../../lib/milestones.js";
import { cleanBody } from "../../../../lib/messages.js";

async function messageAccess(env, id, user) {
  const m = await env.DB.prepare("SELECT * FROM project_messages WHERE id = ?").bind(String(id || "")).first();
  if (!m) return null;
  const access = await visibleProject(env, m.project_id, user);
  return access ? { message: m, ...access } : null;
}
export { messageAccess };

export async function onRequestPatch({ request, env, data, params }) {
  const access = await messageAccess(env, params.id, data.user);
  if (!access || access.message.deleted_at) return json({ error: "Message not found." }, 404);
  if (access.message.user_id !== data.user.id) return json({ error: "You can only edit your own messages." }, 403);
  const [people, tasks] = await Promise.all([
    projectPeople(env, access.project),
    env.DB.prepare("SELECT id FROM tasks WHERE project_id = ?").bind(access.project.id).all(),
  ]);
  const { body, mentions } = cleanBody(((await readJson(request)) || {}).body, { people, taskIds: tasks.results.map((t) => t.id) });
  if (!body) return json({ error: "A message can't be empty. Delete it instead." }, 400);
  const now = Date.now();
  await env.DB.prepare("UPDATE project_messages SET body = ?, mentions = ?, edited_at = ?, updated_at = ? WHERE id = ?").bind(body, JSON.stringify(mentions), now, now, access.message.id).run();
  return json({ ok: true });
}

export async function onRequestDelete({ env, data, params }) {
  const access = await messageAccess(env, params.id, data.user);
  if (!access || access.message.deleted_at) return json({ error: "Message not found." }, 404);
  if (access.message.user_id !== data.user.id && access.role !== "owner") return json({ error: "Only the author or the project owner can delete a message." }, 403);
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("UPDATE project_messages SET body = '', mentions = '[]', deleted_at = ?, updated_at = ? WHERE id = ?").bind(now, now, access.message.id),
    env.DB.prepare("DELETE FROM message_reactions WHERE message_id = ?").bind(access.message.id),
  ]);
  return json({ ok: true });
}
