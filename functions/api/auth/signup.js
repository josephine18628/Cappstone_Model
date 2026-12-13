import { json, readJson, hashPassword, createSession, normalizeEmail, isValidEmail } from "../../../lib/auth.js";

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (!body) return json({ error: "Invalid request." }, 400);

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = normalizeEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";

  if (!name || name.length > 80) return json({ error: "Enter your full name.", field: "name" }, 400);
  if (!isValidEmail(email)) return json({ error: "Enter a valid email address.", field: "email" }, 400);
  if (password.length < 8) return json({ error: "Password must be at least 8 characters.", field: "password" }, 400);
  if (password.length > 128) return json({ error: "Password must be 128 characters or fewer.", field: "password" }, 400);

  const existing = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  if (existing) return json({ error: "An account with this email already exists. Try logging in.", field: "email" }, 409);

  const id = crypto.randomUUID();
  try {
    await env.DB.prepare("INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(id, name, email, await hashPassword(password), Date.now())
      .run();
  } catch (err) {
    // Two sign-ups with the same email at once: the UNIQUE constraint catches the second
    if (String(err).includes("UNIQUE")) return json({ error: "An account with this email already exists. Try logging in.", field: "email" }, 409);
    throw err;
  }

  const cookie = await createSession(env, id, true);
  return json({ user: { id, name, email } }, 201, { "Set-Cookie": cookie });
}
