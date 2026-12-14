// Assign teammates (or people with a pending invite) to one of my projects
import { json, readJson } from "../../../../lib/auth.js";
import { normalizeEmail, assignableEmails } from "../../../../lib/team.js";

async function ownProject(env, id, userId) {
  return env.DB.prepare("SELECT id FROM projects WHERE id = ? AND owner_id = ?").bind(id, userId).first();
}

// { email, role: "member" | "supervisor" }; adding someone who's already on the project changes their role
export async function onRequestPost({ request, env, data, params }) {
  if (!(await ownProject(env, params.id, data.user.id))) return json({ error: "Project not found." }, 404);
  const body = (await readJson(request)) || {};
  const email = normalizeEmail(body.email);
  const role = body.role === "supervisor" ? "supervisor" : "member";
  if (!(await assignableEmails(env, data.user.id)).has(email)) return json({ error: "Invite them to your team first." }, 400);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO project_members (project_id, email, added_at, role) VALUES (?, ?, ?, ?) ON CONFLICT(project_id, email) DO UPDATE SET role = excluded.role").bind(params.id, email, Date.now(), role),
    env.DB.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").bind(Date.now(), params.id),
  ]);
  return json({ ok: true });
}

export async function onRequestDelete({ request, env, data, params }) {
  if (!(await ownProject(env, params.id, data.user.id))) return json({ error: "Project not found." }, 404);
  const email = normalizeEmail(new URL(request.url).searchParams.get("email"));
  await env.DB.prepare("DELETE FROM project_members WHERE project_id = ? AND email = ?").bind(params.id, email).run();
  return json({ ok: true });
}
