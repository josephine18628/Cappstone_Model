// Revoke a pending invite (owner only); also removes the invitee from the owner's projects
import { json } from "../../../../../lib/auth.js";

export async function onRequestDelete({ env, data, params }) {
  const invite = await env.DB.prepare("SELECT id, email FROM invites WHERE id = ? AND owner_id = ? AND status = 'pending'").bind(params.id, data.user.id).first();
  if (!invite) return json({ error: "Invite not found." }, 404);
  await env.DB.batch([
    env.DB.prepare("UPDATE invites SET status = 'revoked', updated_at = ? WHERE id = ?").bind(Date.now(), invite.id),
    env.DB.prepare("DELETE FROM project_members WHERE email = ? AND project_id IN (SELECT id FROM projects WHERE owner_id = ?)").bind(invite.email, data.user.id),
  ]);
  return json({ ok: true });
}
