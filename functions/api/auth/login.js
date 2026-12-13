import { json, readJson, verifyPassword, createSession, normalizeEmail, DUMMY_HASH } from "../../../lib/auth.js";
import { verifyTurnstile } from "../../../lib/turnstile.js";
import { LIMITS, clientIp, retryAfter, recordAttempt, clearAttempts, tooManyRequests } from "../../../lib/ratelimit.js";

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (!body) return json({ error: "Invalid request." }, 400);

  const email = normalizeEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) return json({ error: "Enter your email and password." }, 400);

  const ip = clientIp(request);
  const ipWait = await retryAfter(env, LIMITS.loginIp, ip);
  if (ipWait) return tooManyRequests(ipWait, "Too many login attempts from your network.");
  const emailWait = await retryAfter(env, LIMITS.loginEmail, email);
  if (emailWait) return tooManyRequests(emailWait, "Too many failed attempts for this account.");

  await recordAttempt(env, LIMITS.loginIp, ip);
  if (!(await verifyTurnstile(request, env, body.turnstileToken, "login"))) {
    return json({ error: "Security check failed. Please try again.", field: "turnstile" }, 403);
  }

  const user = await env.DB.prepare("SELECT id, name, email, password_hash FROM users WHERE email = ?").bind(email).first();
  const ok = await verifyPassword(password.slice(0, 128), user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) {
    await recordAttempt(env, LIMITS.loginEmail, email);
    return json({ error: "Incorrect email or password." }, 401);
  }

  await clearAttempts(env, LIMITS.loginEmail, email);
  const cookie = await createSession(env, user.id, body.remember !== false);
  return json({ user: { id: user.id, name: user.name, email: user.email } }, 200, { "Set-Cookie": cookie });
}
