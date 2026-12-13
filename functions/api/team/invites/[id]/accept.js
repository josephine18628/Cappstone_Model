// Accept an invite shown inside Kowari; it must be addressed to the signed-in user's email
import { json } from "../../../../../lib/auth.js";
import { acceptInvite } from "../../../../../lib/team.js";

export async function onRequestPost({ env, data, params }) {
  const invite = await env.DB.prepare("SELECT * FROM invites WHERE id = ? AND email = ? AND status = 'pending' AND expires_at > ?").bind(params.id, data.user.email, Date.now()).first();
  if (!invite) return json({ error: "This invite is no longer available." }, 404);
  await acceptInvite(env, invite, data.user);
  return json({ ok: true, ownerId: invite.owner_id });
}
