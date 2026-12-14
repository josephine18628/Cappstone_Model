// One task: everything about it (with comments and history), changes, and deleting it
import { json, readJson } from "../../../../lib/auth.js";
import { projectPeople } from "../../../../lib/milestones.js";
import { taskAccess, shapeTask, readTaskFields, logActivity, describeChanges } from "../../../../lib/tasks.js";

export async function onRequestGet({ env, data, params }) {
  const access = await taskAccess(env, params.id, data.user);
  if (!access) return json({ error: "Task not found." }, 404);
  const [comments, activity] = await Promise.all([
    env.DB.prepare(
      `SELECT c.id, c.body, c.created_at, c.user_id, u.name, u.avatar_style, u.avatar_seed FROM task_comments c LEFT JOIN users u ON u.id = c.user_id
       WHERE c.task_id = ? ORDER BY c.created_at`,
    ).bind(access.task.id).all(),
    env.DB.prepare("SELECT actor, kind, detail, created_at FROM project_activity WHERE task_id = ? ORDER BY created_at DESC LIMIT 50").bind(access.task.id).all(),
  ]);
  return json({
    task: shapeTask(access.task, { comments: comments.results.length }),
    comments: comments.results.map((c) => ({ id: c.id, body: c.body, createdAt: c.created_at, mine: c.user_id === data.user.id, name: c.name || "Someone", avatar: c.avatar_style ? { style: c.avatar_style, seed: c.avatar_seed } : null })),
    activity: activity.results.map((a) => ({ actor: a.actor, kind: a.kind, detail: JSON.parse(a.detail || "{}"), at: a.created_at })),
  });
}

export async function onRequestPatch({ request, env, data, params }) {
  const access = await taskAccess(env, params.id, data.user);
  if (!access) return json({ error: "Task not found." }, 404);
  const task = access.task;
  const body = (await readJson(request)) || {};
  const [people, milestones] = await Promise.all([
    projectPeople(env, access.project),
    env.DB.prepare("SELECT id FROM milestones WHERE project_id = ?").bind(task.project_id).all(),
  ]);
  const { fields, error } = readTaskFields({ ...body, _currentStart: task.start_date, _currentDue: task.due_date }, { people, milestones: milestones.results.map((m) => m.id) });
  if (error) return json({ error }, 400);
  const now = Date.now();
  if (fields.status && fields.status !== task.status) {
    fields.completed_at = fields.status === "done" ? now : null;
    if (fields.status !== "todo" && !task.started_at) fields.started_at = now;
  }
  const keys = Object.keys(fields);
  if (!keys.length) return json({ task: shapeTask(task) });
  await env.DB.prepare(`UPDATE tasks SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`).bind(...keys.map((k) => fields[k]), now, task.id).run();
  for (const change of describeChanges(task, fields, people)) {
    await logActivity(env, { projectId: task.project_id, taskId: task.id, user: data.user, actor: data.actor, ...change });
  }
  await env.DB.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").bind(now, task.project_id).run();
  const updated = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(task.id).first();
  return json({ task: shapeTask(updated) });
}

// The project owner, or whoever created the task
export async function onRequestDelete({ env, data, params }) {
  const access = await taskAccess(env, params.id, data.user);
  if (!access) return json({ error: "Task not found." }, 404);
  if (access.role !== "owner" && access.task.created_by !== data.user.id) return json({ error: "Only the project owner or the task's creator can delete it." }, 403);
  await env.DB.prepare("DELETE FROM tasks WHERE id = ?").bind(access.task.id).run();
  await logActivity(env, { projectId: access.task.project_id, user: data.user, actor: data.actor, kind: "deleted", detail: { title: access.task.title } });
  return json({ ok: true });
}
