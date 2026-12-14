// List a project's milestones, or add one
import { json, readJson } from "../../../lib/auth.js";
import { visibleProject } from "../../../lib/team.js";
import { projectPeople, readFields, shape } from "../../../lib/milestones.js";

const MAX_PER_PROJECT = 60;

export async function onRequestGet({ request, env, data }) {
  const access = await visibleProject(env, new URL(request.url).searchParams.get("project") || "", data.user);
  if (!access) return json({ error: "Project not found." }, 404);
  const { results } = await env.DB.prepare("SELECT * FROM milestones WHERE project_id = ? ORDER BY due_date IS NULL, due_date, created_at").bind(access.project.id).all();
  return json({
    project: { id: access.project.id, title: access.project.title, stage: access.project.stage },
    role: access.role,
    people: await projectPeople(env, access.project),
    milestones: results.map(shape),
  });
}

export async function onRequestPost({ request, env, data }) {
  const body = (await readJson(request)) || {};
  const access = await visibleProject(env, body.projectId || "", data.user);
  if (!access) return json({ error: "Project not found." }, 404);
  const { fields, error } = readFields(body, await projectPeople(env, access.project));
  if (error) return json({ error }, 400);
  if (!fields.title) return json({ error: "Give the milestone a title.", field: "title" }, 400);
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM milestones WHERE project_id = ?").bind(access.project.id).first();
  if (n >= MAX_PER_PROJECT) return json({ error: `A project can have up to ${MAX_PER_PROJECT} milestones.` }, 400);
  const now = Date.now();
  const m = { id: crypto.randomUUID(), project_id: access.project.id, title: fields.title, description: fields.description || "", due_date: fields.due_date || null, start_date: fields.start_date || null, status: "todo", assignee_email: fields.assignee_email || null, completed_at: null, updated_at: now };
  await env.DB.prepare("INSERT INTO milestones (id, project_id, title, description, due_date, start_date, status, assignee_email, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'todo', ?, ?, ?, ?)")
    .bind(m.id, m.project_id, m.title, m.description, m.due_date, m.start_date, m.assignee_email, data.user.id, now, now).run();
  return json({ milestone: shape(m) }, 201);
}
