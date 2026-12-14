// Admin → Status: run the live checks of everything Kowari depends on (lib/status.js).
// GET ?only=id,id re-runs just those checks.
import { json } from "../../../lib/auth.js";
import { notAdmin } from "../../../lib/admin.js";
import { runChecks, CHECKS } from "../../../lib/status.js";

export async function onRequestGet({ request, env, data }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  const url = new URL(request.url);
  const only = (url.searchParams.get("only") || "").split(",").filter((id) => CHECKS.some((c) => c.id === id));
  // The AI checks record their (tiny) usage against the admin who ran them
  return json(await runChecks(env, { origin: url.origin, only: only.length ? only : null, userId: data.user.id }));
}
