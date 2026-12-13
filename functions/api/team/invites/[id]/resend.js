// Send a pending invite again with a fresh link (the old link stops working)
import { json } from "../../../../../lib/auth.js";
import { LIMITS, retryAfter, recordAttempt, tooManyRequests } from "../../../../../lib/ratelimit.js";
import { newInviteToken, inviteLink, sendInviteEmail, INVITE_DAYS } from "../../../../../lib/team.js";

export async function onRequestPost({ env, data, params }) {
  const me = data.user;
  const invite = await env.DB.prepare("SELECT id, email FROM invites WHERE id = ? AND owner_id = ? AND status = 'pending'").bind(params.id, me.id).first();
  if (!invite) return json({ error: "Invite not found." }, 404);
  const wait = await retryAfter(env, LIMITS.invites, me.id);
  if (wait) return tooManyRequests(wait, "You've sent a lot of invites today.");
  await recordAttempt(env, LIMITS.invites, me.id);

  const now = Date.now();
  const { token, hash } = await newInviteToken();
  await env.DB.prepare("UPDATE invites SET token_hash = ?, updated_at = ?, expires_at = ? WHERE id = ?").bind(hash, now, now + INVITE_DAYS * 86400000, invite.id).run();
  const { results } = await env.DB.prepare("SELECT p.title FROM project_members pm JOIN projects p ON p.id = pm.project_id WHERE pm.email = ? AND p.owner_id = ?").bind(invite.email, me.id).all();
  const link = inviteLink(token);
  const emailStatus = await sendInviteEmail(env, { to: invite.email, inviter: me, link, projects: results.map((r) => r.title) });
  await env.DB.prepare("UPDATE invites SET email_status = ? WHERE id = ?").bind(emailStatus, invite.id).run();
  return json({ ok: true, emailStatus, link });
}
