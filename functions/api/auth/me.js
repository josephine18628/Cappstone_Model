import { json, getSessionUser } from "../../../lib/auth.js";
import { isAdmin } from "../../../lib/admin.js";
import { featuresFor } from "../../../lib/features.js";

export async function onRequestGet({ request, env }) {
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: "Not signed in." }, 401);
  const { session_id, last_seen_at, ...safe } = user;
  const [access, place] = await Promise.all([
    featuresFor(env, user, { explain: true }),
    // Their school's country (ISO 3166 alpha-2): datasets and ideas show figures for it first
    env.DB.prepare("SELECT s.country_code FROM user_profiles p JOIN schools s ON s.id = p.school_id WHERE p.user_id = ?").bind(user.id).first().catch(() => null),
  ]);
  return json({ user: { ...safe, isAdmin: isAdmin(env, user), role: access.role, features: access.features, country: place ? place.country_code : null } });
}
