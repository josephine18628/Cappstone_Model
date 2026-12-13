// Remove a member from my team; they also leave my projects
import { json } from "../../../../lib/auth.js";

export async function onRequestDelete({ env, data, params }) {
  const member = await env.DB.prepare("SELECT u.email FROM team_members t JOIN users u ON u.id = t.member_id WHERE t.owner_id = ? AND t.member_id = ?").bind(data.user.id, params.id).first();
  if (!member) return json({ error: "Member not found." }, 404);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM team_members WHERE owner_id = ? AND member_id = ?").bind(data.user.id, params.id),
    env.DB.prepare("DELETE FROM project_members WHERE email = ? AND project_id IN (SELECT id FROM projects WHERE owner_id = ?)").bind(member.email, data.user.id),
  ]);
  return json({ ok: true });
}
