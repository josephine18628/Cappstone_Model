import { json, readJson, verifyPassword, createSession, normalizeEmail, DUMMY_HASH } from "../../../lib/auth.js";

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (!body) return json({ error: "Invalid request." }, 400);

  const email = normalizeEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) return json({ error: "Enter your email and password." }, 400);

  const user = await env.DB.prepare("SELECT id, name, email, password_hash FROM users WHERE email = ?").bind(email).first();
  const ok = await verifyPassword(password.slice(0, 128), user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) return json({ error: "Incorrect email or password." }, 401);

  const cookie = await createSession(env, user.id, body.remember !== false);
  return json({ user: { id: user.id, name: user.name, email: user.email } }, 200, { "Set-Cookie": cookie });
}
