import { json, getSessionUser } from "../../../lib/auth.js";
import { isAdmin } from "../../../lib/admin.js";

export async function onRequestGet({ request, env }) {
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: "Not signed in." }, 401);
  const { session_id, last_seen_at, ...safe } = user;
  return json({ user: { ...safe, isAdmin: isAdmin(env, user) } });
}
