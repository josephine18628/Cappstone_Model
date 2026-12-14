// Admin: roles and feature gating. GET returns every feature, each role's preset and the global switches;
// PUT changes one preset ({ role, feature, enabled }) or one global switch ({ feature, state: roles|on|off }).
import { json, readJson } from "../../../lib/auth.js";
import { notAdmin } from "../../../lib/admin.js";
import { FEATURES, FEATURE_IDS, ROLES, DEFAULTS, rolePresets, clearFeatureCache } from "../../../lib/features.js";

export async function onRequestGet({ env, data }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  clearFeatureCache();
  const s = await rolePresets(env);
  const { results } = await env.DB.prepare("SELECT role, COUNT(*) AS n FROM user_profiles GROUP BY role").all();
  const { n: overrides } = await env.DB.prepare("SELECT COUNT(DISTINCT user_id) AS n FROM user_features").first();
  return json({ features: FEATURES, roles: ROLES, presets: s.roles, defaults: DEFAULTS, global: s.global, people: Object.fromEntries(results.map((r) => [r.role, r.n])), peopleWithExceptions: overrides });
}

export async function onRequestPut({ request, env, data }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  const body = (await readJson(request)) || {};
  if (!FEATURE_IDS.includes(body.feature)) return json({ error: "Unknown feature." }, 400);
  const now = Date.now();
  if (body.state !== undefined) {
    if (!["roles", "on", "off"].includes(body.state)) return json({ error: "Use roles, on or off." }, 400);
    await env.DB.prepare("INSERT INTO feature_flags (feature, state, updated_at) VALUES (?, ?, ?) ON CONFLICT(feature) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at").bind(body.feature, body.state, now).run();
  } else {
    if (!ROLES.includes(body.role)) return json({ error: "Unknown role." }, 400);
    await env.DB.prepare("INSERT INTO role_features (role, feature, enabled, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(role, feature) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at").bind(body.role, body.feature, body.enabled ? 1 : 0, now).run();
  }
  clearFeatureCache();
  return json({ ok: true });
}
