// Change display name
import { json, readJson } from "../../../lib/auth.js";

export async function onRequestPatch({ request, env, data }) {
  const body = (await readJson(request)) || {};
  const name = typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim() : "";
  if (!name || name.length > 80) return json({ error: "Enter your name (up to 80 characters).", field: "name" }, 400);
  await env.DB.prepare("UPDATE users SET name = ? WHERE id = ?").bind(name, data.user.id).run();
  return json({ ok: true, name });
}
