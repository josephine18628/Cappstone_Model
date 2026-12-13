import { json } from "../../../../../lib/auth.js";

export async function onRequestPost({ env, data, params }) {
  const invite = await env.DB.prepare("SELECT id, owner_id, email FROM invites WHERE id = ? AND email = ? AND status = 'pending'").bind(params.id, data.user.email).first();
  if (!invite) return json({ error: "This invite is no longer available." }, 404);
  await env.DB.batch([
    env.DB.prepare("UPDATE invites SET status = 'declined', updated_at = ? WHERE id = ?").bind(Date.now(), invite.id),
    env.DB.prepare("DELETE FROM project_members WHERE email = ? AND project_id IN (SELECT id FROM projects WHERE owner_id = ?)").bind(invite.email, invite.owner_id),
  ]);
  return json({ ok: true });
}
