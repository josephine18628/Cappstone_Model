// Invite someone to my team by email, optionally adding them to some of my projects straight away
import { json, readJson } from "../../../../lib/auth.js";
import { LIMITS, retryAfter, recordAttempt, tooManyRequests } from "../../../../lib/ratelimit.js";
import { normalizeEmail, isValidEmail, newInviteToken, inviteLink, sendInviteEmail, INVITE_DAYS } from "../../../../lib/team.js";

export async function onRequestPost({ request, env, data }) {
  const me = data.user;
  const body = (await readJson(request)) || {};
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) return json({ error: "Enter a valid email address.", field: "email" }, 400);
  if (email === me.email) return json({ error: "That's your own email.", field: "email" }, 400);

  const already = await env.DB.prepare("SELECT 1 FROM team_members t JOIN users u ON u.id = t.member_id WHERE t.owner_id = ? AND u.email = ?").bind(me.id, email).first();
  if (already) return json({ error: "They're already on your team.", field: "email" }, 409);

  const wait = await retryAfter(env, LIMITS.invites, me.id);
  if (wait) return tooManyRequests(wait, "You've sent a lot of invites today.");
  await recordAttempt(env, LIMITS.invites, me.id);

  // Only the inviter's own projects can be assigned
  const wanted = Array.isArray(body.projectIds) ? body.projectIds.filter((id) => typeof id === "string").slice(0, 20) : [];
  const { results: projects } = wanted.length
    ? await env.DB.prepare(`SELECT id, title FROM projects WHERE owner_id = ? AND id IN (${wanted.map(() => "?").join(",")})`).bind(me.id, ...wanted).all()
    : { results: [] };

  const now = Date.now();
  const { token, hash } = await newInviteToken();
  // A new invite to the same person replaces the old pending one (and its link)
  const existing = await env.DB.prepare("SELECT id FROM invites WHERE owner_id = ? AND email = ? AND status = 'pending'").bind(me.id, email).first();
  const id = existing ? existing.id : crypto.randomUUID();
  const statements = [
    existing
      ? env.DB.prepare("UPDATE invites SET token_hash = ?, email_status = 'pending', updated_at = ?, expires_at = ? WHERE id = ?").bind(hash, now, now + INVITE_DAYS * 86400000, id)
      : env.DB.prepare("INSERT INTO invites (id, owner_id, email, token_hash, created_at, updated_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(id, me.id, email, hash, now, now, now + INVITE_DAYS * 86400000),
    // Brought in to supervise: their place on these projects is as supervisor
    ...projects.map((p) => env.DB.prepare("INSERT INTO project_members (project_id, email, added_at, role) VALUES (?, ?, ?, ?) ON CONFLICT(project_id, email) DO UPDATE SET role = excluded.role").bind(p.id, email, now, body.projectRole === "supervisor" ? "supervisor" : "member")),
  ];
  await env.DB.batch(statements);

  const link = inviteLink(token);
  const emailStatus = await sendInviteEmail(env, { to: email, inviter: me, link, projects: projects.map((p) => p.title) });
  await env.DB.prepare("UPDATE invites SET email_status = ? WHERE id = ?").bind(emailStatus, id).run();

  // The link is returned so the inviter can share it themselves if the email doesn't arrive
  return json({ invite: { id, email, emailStatus }, link }, 201);
}
