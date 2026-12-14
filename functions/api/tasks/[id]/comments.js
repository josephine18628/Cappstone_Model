// Discuss a task
import { json, readJson } from "../../../../lib/auth.js";
import { cleanBlock } from "../../../../lib/team.js";
import { taskAccess, logActivity } from "../../../../lib/tasks.js";

export async function onRequestPost({ request, env, data, params }) {
  const access = await taskAccess(env, params.id, data.user);
  if (!access) return json({ error: "Task not found." }, 404);
  const body = cleanBlock(((await readJson(request)) || {}).body, 4000);
  if (!body) return json({ error: "Write a comment first." }, 400);
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM task_comments WHERE task_id = ?").bind(access.task.id).first();
  if (n >= 500) return json({ error: "This task has a lot of comments already." }, 400);
  const comment = { id: crypto.randomUUID(), body, createdAt: Date.now() };
  await env.DB.prepare("INSERT INTO task_comments (id, task_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)").bind(comment.id, access.task.id, data.user.id, body, comment.createdAt).run();
  await logActivity(env, { projectId: access.task.project_id, taskId: access.task.id, user: data.user, actor: data.actor, kind: "commented", detail: { excerpt: body.slice(0, 120) } });
  return json({ comment: { ...comment, mine: true, name: data.user.name, avatar: data.user.avatar || null } }, 201);
}
