// Admin: every user, searchable and sortable, with what they've done in Kowari and what their AI use cost
import { json, avatarOf } from "../../../../lib/auth.js";
import { notAdmin, rangeFrom } from "../../../../lib/admin.js";
import { ROLES } from "../../../../lib/profile.js";

const SORTS = { recent: "u.created_at DESC", active: "COALESCE(u.last_seen_at, 0) DESC", cost: "cost DESC", name: "u.name COLLATE NOCASE ASC" };

export async function onRequestGet({ request, env, data }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  const url = new URL(request.url);
  const { since } = rangeFrom(url);
  const q = (url.searchParams.get("q") || "").trim().slice(0, 80);
  const sort = SORTS[url.searchParams.get("sort")] || SORTS.recent;
  const page = Math.max(0, Number(url.searchParams.get("page")) || 0);
  const like = `%${q.replace(/[%_]/g, "")}%`;
  // ?role=supervisor narrows the list to one role (people without a profile count as students)
  const role = ROLES.includes(url.searchParams.get("role")) ? url.searchParams.get("role") : null;
  const conditions = [q ? "(u.name LIKE ?2 OR u.email LIKE ?2 OR s.name LIKE ?2)" : null, role ? `COALESCE(p.role, 'student') = ?${q ? 3 : 2}` : null].filter(Boolean);
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.name, u.email, u.created_at, u.last_seen_at, u.onboarded_at, u.avatar_style, u.avatar_seed,
       p.role, p.programme, s.name AS school,
       (SELECT COALESCE(SUM(cost_usd), 0) FROM ai_usage a WHERE a.user_id = u.id AND a.created_at > ?1) AS cost,
       (SELECT COALESCE(SUM(cost_usd), 0) FROM ai_usage a WHERE a.user_id = u.id) AS cost_all,
       (SELECT COUNT(*) FROM idea_chats c WHERE c.user_id = u.id) AS chats,
       (SELECT COUNT(*) FROM projects pr WHERE pr.owner_id = u.id) AS projects,
       (SELECT COUNT(*) FROM documents d WHERE d.owner_id = u.id) AS documents
     FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id LEFT JOIN schools s ON s.id = p.school_id
     ${where} ORDER BY ${sort} LIMIT 51 OFFSET ${page * 50}`,
  ).bind(since, ...(q ? [like] : []), ...(role ? [role] : [])).all();
  return json({
        // Everyone has a DiceBear picture: their choice, or the default generated from their id (as in the app)
    users: results.slice(0, 50).map((u) => ({ ...u, avatar: avatarOf(u), avatar_style: undefined, avatar_seed: undefined })),
    more: results.length > 50,
    page,
  });
}
