// Admin: what one person can use, and why. PUT { role } changes their role; PUT { feature, value } sets
// an exception: "allow", "block" or "inherit" (follow their role and the global switches).
import { json, readJson } from "../../../../../lib/auth.js";
import { notAdmin } from "../../../../../lib/admin.js";
import { featuresFor, FEATURE_IDS, ROLES, clearFeatureCache } from "../../../../../lib/features.js";

async function person(env, id) {
  return env.DB.prepare("SELECT id, name, email FROM users WHERE id = ?").bind(String(id || "")).first();
}

export async function onRequestGet({ env, data, params }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  const user = await person(env, params.id);
  if (!user) return json({ error: "No such user." }, 404);
  return json({ user: { id: user.id, name: user.name, email: user.email }, ...(await featuresFor(env, user, { explain: true })) });
}

export async function onRequestPut({ request, env, data, params }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  const user = await person(env, params.id);
  if (!user) return json({ error: "No such user." }, 404);
  const body = (await readJson(request)) || {};
  if (body.role !== undefined) {
    if (!ROLES.includes(body.role)) return json({ error: "Unknown role." }, 400);
    const res = await env.DB.prepare("UPDATE user_profiles SET role = ?, updated_at = ? WHERE user_id = ?").bind(body.role, Date.now(), user.id).run();
    if (!res.meta.changes) await env.DB.prepare("INSERT INTO user_profiles (user_id, role, updated_at) VALUES (?, ?, ?)").bind(user.id, body.role, Date.now()).run();
  } else {
    if (!FEATURE_IDS.includes(body.feature)) return json({ error: "Unknown feature." }, 400);
    if (body.value === "inherit") await env.DB.prepare("DELETE FROM user_features WHERE user_id = ? AND feature = ?").bind(user.id, body.feature).run();
    else if (body.value === "allow" || body.value === "block") {
      await env.DB.prepare("INSERT INTO user_features (user_id, feature, enabled, granted_by, note, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, feature) DO UPDATE SET enabled = excluded.enabled, granted_by = excluded.granted_by, note = excluded.note, created_at = excluded.created_at")
        .bind(user.id, body.feature, body.value === "allow" ? 1 : 0, data.user.id, typeof body.note === "string" ? body.note.slice(0, 200) : null, Date.now()).run();
    } else return json({ error: "Use allow, block or inherit." }, 400);
  }
  clearFeatureCache();
  return json({ ok: true, ...(await featuresFor(env, user, { explain: true })) });
}
