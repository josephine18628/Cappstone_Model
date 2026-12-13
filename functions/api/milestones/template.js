// Fill a project with the standard capstone milestones, spaced between today and the final deadline
import { json, readJson } from "../../../lib/auth.js";
import { visibleProject } from "../../../lib/team.js";
import { TEMPLATE, validDate } from "../../../lib/milestones.js";

export async function onRequestPost({ request, env, data }) {
  const body = (await readJson(request)) || {};
  const access = await visibleProject(env, body.projectId || "", data.user);
  if (!access) return json({ error: "Project not found." }, 404);
  const final = validDate(body.finalDate);
  const start = new Date(new Date().toISOString().slice(0, 10));
  if (!final || new Date(final) <= start) return json({ error: "Pick a final deadline in the future.", field: "finalDate" }, 400);
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM milestones WHERE project_id = ?").bind(access.project.id).first();
  if (n > 0) return json({ error: "This project already has milestones." }, 409);

  const span = new Date(final) - start;
  const now = Date.now();
  await env.DB.batch(TEMPLATE.map((t) => {
    const due = new Date(start.getTime() + Math.round(span * t.share)).toISOString().slice(0, 10);
    return env.DB.prepare("INSERT INTO milestones (id, project_id, title, description, due_date, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'todo', ?, ?, ?)")
      .bind(crypto.randomUUID(), access.project.id, t.title, t.description, due, data.user.id, now, now);
  }));
  return json({ ok: true, count: TEMPLATE.length }, 201);
}
