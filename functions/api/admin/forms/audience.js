// Admin: schools that have people on Kowari (to choose who a form goes to), and how many a choice reaches
import { json } from "../../../../lib/auth.js";
import { notAdmin } from "../../../../lib/admin.js";
import { cleanAudience, countAudience, ROLES } from "../../../../lib/forms.js";

export async function onRequestGet({ request, env, data }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  const url = new URL(request.url);
  const audience = cleanAudience({
    type: url.searchParams.get("type"),
    schoolIds: (url.searchParams.get("schools") || "").split(",").filter(Boolean),
    roles: (url.searchParams.get("roles") || "").split(",").filter(Boolean),
  });
  const { results } = await env.DB.prepare(
    "SELECT s.id, s.name, s.country, COUNT(*) AS users FROM user_profiles p JOIN schools s ON s.id = p.school_id GROUP BY s.id ORDER BY users DESC, s.name LIMIT 500",
  ).all();
  return json({ schools: results, roles: ROLES, reach: await countAudience(env, audience) });
}
