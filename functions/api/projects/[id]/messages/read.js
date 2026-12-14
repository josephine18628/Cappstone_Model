// Mark the conversation read up to now
import { json } from "../../../../../lib/auth.js";
import { visibleProject } from "../../../../../lib/team.js";

export async function onRequestPost({ env, data, params }) {
  const access = await visibleProject(env, params.id, data.user);
  if (!access) return json({ error: "Project not found." }, 404);
  await env.DB.prepare("INSERT INTO project_reads (project_id, user_id, last_read_at) VALUES (?, ?, ?) ON CONFLICT(project_id, user_id) DO UPDATE SET last_read_at = excluded.last_read_at")
    .bind(access.project.id, data.user.id, Date.now()).run();
  return json({ ok: true });
}
