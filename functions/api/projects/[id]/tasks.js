// A project's tasks (with the people, milestones and labels the views need), and adding a task
import { json, readJson } from "../../../../lib/auth.js";
import { visibleProject } from "../../../../lib/team.js";
import { projectPeople, shape as shapeMilestone } from "../../../../lib/milestones.js";
import { shapeTask, readTaskFields, logActivity, MAX_TASKS } from "../../../../lib/tasks.js";

export async function onRequestGet({ env, data, params }) {
  const access = await visibleProject(env, params.id, data.user);
  if (!access) return json({ error: "Project not found." }, 404);
  const id = access.project.id;
  const [tasks, milestones, people, comments] = await Promise.all([
    env.DB.prepare("SELECT * FROM tasks WHERE project_id = ? ORDER BY position, created_at").bind(id).all(),
    env.DB.prepare("SELECT * FROM milestones WHERE project_id = ? ORDER BY due_date IS NULL, due_date, created_at").bind(id).all(),
    projectPeople(env, access.project),
    env.DB.prepare("SELECT c.task_id, COUNT(*) AS n FROM task_comments c JOIN tasks t ON t.id = c.task_id WHERE t.project_id = ? GROUP BY c.task_id").bind(id).all(),
  ]);
  const commentCount = Object.fromEntries(comments.results.map((r) => [r.task_id, r.n]));
  const shaped = tasks.results.map((t) => shapeTask(t, { comments: commentCount[t.id] || 0 }));
  const labels = [...new Set(shaped.flatMap((t) => t.labels))].sort();
  return json({
    project: { id, title: access.project.title, stage: access.project.stage, role: access.role, createdAt: access.project.created_at },
    tasks: shaped, milestones: milestones.results.map(shapeMilestone), people, labels,
  });
}

export async function onRequestPost({ request, env, data, params }) {
  const access = await visibleProject(env, params.id, data.user);
  if (!access) return json({ error: "Project not found." }, 404);
  const project = access.project;
  const body = (await readJson(request)) || {};
  const [people, milestones] = await Promise.all([
    projectPeople(env, project),
    env.DB.prepare("SELECT id FROM milestones WHERE project_id = ?").bind(project.id).all(),
  ]);
  const { fields, error } = readTaskFields({ ...body, title: body.title ?? "" }, { people, milestones: milestones.results.map((m) => m.id) });
  if (error) return json({ error }, 400);
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM tasks WHERE project_id = ?").bind(project.id).first();
  if (n >= MAX_TASKS) return json({ error: `A project can have up to ${MAX_TASKS} tasks.` }, 400);
  const status = fields.status || "todo";
  // New tasks go to the bottom of their column unless a position was given
  const last = await env.DB.prepare("SELECT MAX(position) AS p FROM tasks WHERE project_id = ? AND status = ?").bind(project.id, status).first();
  const now = Date.now();
  const t = {
    id: crypto.randomUUID(), project_id: project.id, milestone_id: fields.milestone_id || null, title: fields.title, description: fields.description || "",
    status, priority: fields.priority || "none", assignee_email: fields.assignee_email || null, start_date: fields.start_date || null, due_date: fields.due_date || null,
    labels: fields.labels || "[]", checklist: fields.checklist || "[]", position: fields.position ?? (last.p || 0) + 1024,
    created_by: data.user.id, created_at: now, updated_at: now, started_at: status !== "todo" ? now : null, completed_at: status === "done" ? now : null,
  };
  await env.DB.prepare(
    `INSERT INTO tasks (id, project_id, milestone_id, title, description, status, priority, assignee_email, start_date, due_date, labels, checklist, position, created_by, created_at, updated_at, started_at, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(t.id, t.project_id, t.milestone_id, t.title, t.description, t.status, t.priority, t.assignee_email, t.start_date, t.due_date, t.labels, t.checklist, t.position, t.created_by, t.created_at, t.updated_at, t.started_at, t.completed_at).run();
  await logActivity(env, { projectId: project.id, taskId: t.id, user: data.user, actor: data.actor, kind: "created", detail: { title: t.title } });
  await env.DB.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").bind(now, project.id).run();
  return json({ task: shapeTask(t, { comments: 0 }) }, 201);
}
