import { json, getSessionUser } from "../../../lib/auth.js";

export async function onRequestGet({ request, env }) {
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: "Not signed in." }, 401);
  const { session_id, ...safe } = user;
  return json({ user: safe });
}
