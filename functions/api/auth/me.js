import { json, getSessionUser } from "../../../lib/auth.js";
import { isAdmin } from "../../../lib/admin.js";
import { featuresFor } from "../../../lib/features.js";

export async function onRequestGet({ request, env }) {
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: "Not signed in." }, 401);
  const { session_id, last_seen_at, ...safe } = user;
  const access = await featuresFor(env, user, { explain: true });
  return json({ user: { ...safe, isAdmin: isAdmin(env, user), role: access.role, features: access.features } });
}
