// Change password: needs the current one; signs out every other device
import { json, readJson, verifyPassword, hashPassword } from "../../../lib/auth.js";
import { LIMITS, retryAfter, recordAttempt, clearAttempts, tooManyRequests } from "../../../lib/ratelimit.js";

export async function onRequestPost({ request, env, data }) {
  const me = data.user;
  const body = (await readJson(request)) || {};
  const current = typeof body.current === "string" ? body.current : "";
  const next = typeof body.next === "string" ? body.next : "";
  if (next.length < 8) return json({ error: "New password must be at least 8 characters.", field: "next" }, 400);
  if (next.length > 128) return json({ error: "New password must be 128 characters or fewer.", field: "next" }, 400);

  const wait = await retryAfter(env, LIMITS.passwordCheck, me.id);
  if (wait) return tooManyRequests(wait, "Too many wrong passwords.");
  const row = await env.DB.prepare("SELECT password_hash FROM users WHERE id = ?").bind(me.id).first();
  if (!(await verifyPassword(current.slice(0, 128), row.password_hash))) {
    await recordAttempt(env, LIMITS.passwordCheck, me.id);
    return json({ error: "Your current password is incorrect.", field: "current" }, 403);
  }
  await clearAttempts(env, LIMITS.passwordCheck, me.id);
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(await hashPassword(next), me.id),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND id != ?").bind(me.id, me.session_id),
  ]);
  return json({ ok: true });
}
