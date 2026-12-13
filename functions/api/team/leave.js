// Leave someone else's team
import { json, readJson } from "../../../lib/auth.js";

export async function onRequestPost({ request, env, data }) {
  const body = (await readJson(request)) || {};
  const ownerId = typeof body.ownerId === "string" ? body.ownerId : "";
  await env.DB.batch([
    env.DB.prepare("DELETE FROM team_members WHERE owner_id = ? AND member_id = ?").bind(ownerId, data.user.id),
    env.DB.prepare("DELETE FROM project_members WHERE email = ? AND project_id IN (SELECT id FROM projects WHERE owner_id = ?)").bind(data.user.email, ownerId),
  ]);
  return json({ ok: true });
}
