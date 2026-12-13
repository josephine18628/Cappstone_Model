// Start an email change: check the password, then send a confirmation link to the new address.
// The email only changes once that link is opened, so nobody can claim an address they don't control.
import { json, readJson, verifyPassword, normalizeEmail, isValidEmail, sha256, b64url } from "../../../../lib/auth.js";
import { LIMITS, retryAfter, recordAttempt, clearAttempts, tooManyRequests } from "../../../../lib/ratelimit.js";
import { APP_ORIGIN, sendEmailChangeEmail } from "../../../../lib/team.js";

export async function onRequestPost({ request, env, data }) {
  const me = data.user;
  const body = (await readJson(request)) || {};
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) return json({ error: "Enter a valid email address.", field: "email" }, 400);
  if (email === me.email) return json({ error: "That's already your email.", field: "email" }, 400);

  const wait = await retryAfter(env, LIMITS.passwordCheck, me.id);
  if (wait) return tooManyRequests(wait, "Too many wrong passwords.");
  const row = await env.DB.prepare("SELECT password_hash FROM users WHERE id = ?").bind(me.id).first();
  if (!(await verifyPassword(String(body.password || "").slice(0, 128), row.password_hash))) {
    await recordAttempt(env, LIMITS.passwordCheck, me.id);
    return json({ error: "Your password is incorrect.", field: "password" }, 403);
  }
  await clearAttempts(env, LIMITS.passwordCheck, me.id);

  const taken = await env.DB.prepare("SELECT 1 FROM users WHERE email = ?").bind(email).first();
  if (taken) return json({ error: "Another account already uses that email.", field: "email" }, 409);
  const limited = await retryAfter(env, LIMITS.emailChange, me.id);
  if (limited) return tooManyRequests(limited, "You've requested several email changes today.");
  await recordAttempt(env, LIMITS.emailChange, me.id);

  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM email_changes WHERE user_id = ?").bind(me.id),
    env.DB.prepare("INSERT INTO email_changes (id, user_id, new_email, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), me.id, email, await sha256(token), now, now + 24 * 3600 * 1000),
  ]);
  const sent = await sendEmailChangeEmail(env, { to: email, name: me.name, link: `${APP_ORIGIN}/confirm-email?token=${token}` });
  if (sent !== "sent") return json({ error: "We couldn't send the confirmation email. Try again later." }, 502);
  return json({ ok: true, pending: email });
}

// Cancel a pending change
export async function onRequestDelete({ env, data }) {
  await env.DB.prepare("DELETE FROM email_changes WHERE user_id = ?").bind(data.user.id).run();
  return json({ ok: true });
}

export async function onRequestGet({ env, data }) {
  const pending = await env.DB.prepare("SELECT new_email, expires_at FROM email_changes WHERE user_id = ? AND expires_at > ?").bind(data.user.id, Date.now()).first();
  return json({ pending: pending ? pending.new_email : null });
}
