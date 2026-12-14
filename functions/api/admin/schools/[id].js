// Admin: tidy up schools people added during onboarding (fix the name or country, or remove a bad entry)
import { json } from "../../../../lib/auth.js";
import { notAdmin } from "../../../../lib/admin.js";

const nameKey = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();

export async function onRequestPatch({ request, env, data, params }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  const body = await request.json().catch(() => ({}));
  const name = typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim().slice(0, 160) : "";
  if (name.length < 3) return json({ error: "Give the school's full name." }, 400);
  const country = typeof body.country === "string" ? body.country.trim().slice(0, 80) : null;
  try {
    const res = await env.DB.prepare("UPDATE schools SET name = ?, name_key = ?, country = COALESCE(?, country) WHERE id = ? AND source = 'user'")
      .bind(name, nameKey(name), country, Number(params.id)).run();
    if (!res.meta.changes) return json({ error: "Only schools people added can be edited." }, 404);
  } catch {
    return json({ error: "A school with that name already exists in that country." }, 409);
  }
  return json({ ok: true });
}

// Removing a school leaves its people without one (onboarding asks them again next time they edit their profile)
export async function onRequestDelete({ env, data, params }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  const res = await env.DB.prepare("DELETE FROM schools WHERE id = ? AND source = 'user'").bind(Number(params.id)).run();
  if (!res.meta.changes) return json({ error: "Only schools people added can be removed." }, 404);
  return json({ ok: true });
}
