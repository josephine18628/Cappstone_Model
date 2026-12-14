// Admin: one person in full: profile, activity, AI spend by purpose and model, idea chats, projects and documents
import { json } from "../../../../lib/auth.js";
import { notAdmin } from "../../../../lib/admin.js";

const DAY = 86400000;
// The research pipeline's steps (plan, screen, agent, gaps, writers, present) roll up into one feature

export async function onRequestGet({ env, data, params }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  const id = String(params.id);
  const all = async (sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results;
  const user = await env.DB.prepare(
    `SELECT u.id, u.name, u.email, u.created_at, u.last_seen_at, u.onboarded_at, u.avatar_style, u.avatar_seed,
       p.role, p.role_other, p.programme, p.level, p.graduation_year, p.interests, p.stage, p.goals, s.name AS school, s.country
     FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id LEFT JOIN schools s ON s.id = p.school_id WHERE u.id = ?`,
  ).bind(id).first();
  if (!user) return json({ error: "No such user." }, 404);
  const since = Date.now() - 30 * DAY;
  const [byPurpose, byModel, daily, chats, projects, documents, counts, sessions] = await Promise.all([
    all(`SELECT CASE WHEN purpose LIKE 'ideas:%' OR purpose IN ('plan', 'screen', 'agent', 'gaps', 'present') THEN 'ideas' ELSE purpose END AS purpose, COUNT(*) AS calls, SUM(input_tokens) AS input, SUM(output_tokens) AS output, SUM(cost_usd) AS cost FROM ai_usage WHERE user_id = ? GROUP BY 1 ORDER BY cost DESC`, id),
    all("SELECT model, COUNT(*) AS calls, SUM(cost_usd) AS cost FROM ai_usage WHERE user_id = ? GROUP BY model ORDER BY cost DESC", id),
    all(`SELECT CAST(created_at / ${DAY} AS INTEGER) AS day, SUM(cost_usd) AS n FROM ai_usage WHERE user_id = ? AND created_at > ? GROUP BY day`, id, since),
    all(`SELECT c.id, c.title, c.status, c.mode, c.tracks, c.created_at, c.updated_at,
           (SELECT COUNT(*) FROM idea_messages m WHERE m.chat_id = c.id AND m.role = 'research') AS runs,
           (SELECT COUNT(*) FROM ideas i WHERE i.chat_id = c.id) AS ideas,
           (SELECT COALESCE(SUM(cost_usd), 0) FROM ai_usage a WHERE a.chat_id = c.id) AS cost
         FROM idea_chats c WHERE c.user_id = ? ORDER BY c.updated_at DESC LIMIT 30`, id),
    all("SELECT id, title, track, created_at FROM projects WHERE owner_id = ? ORDER BY created_at DESC LIMIT 30", id),
    all("SELECT id, title, template, updated_at FROM documents WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 30", id),
    env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM files WHERE owner_id = ?1) AS files, (SELECT COALESCE(SUM(size), 0) FROM files WHERE owner_id = ?1) AS file_bytes,
         (SELECT COUNT(*) FROM diagrams WHERE owner_id = ?1) AS diagrams, (SELECT COUNT(*) FROM bookmarks WHERE user_id = ?1) AS bookmarks,
         (SELECT COUNT(*) FROM team_members WHERE owner_id = ?1) AS teammates`,
    ).bind(id).first(),
    env.DB.prepare("SELECT COUNT(*) AS n, MAX(created_at) AS last FROM sessions WHERE user_id = ?").bind(id).first(),
  ]);
  const parse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
  const byDay = new Map(daily.map((r) => [r.day, r.n]));
  const start = Math.floor(since / DAY);
  const { avatar_style, avatar_seed, ...rest } = user;
  return json({
    user: { ...rest, interests: parse(user.interests, []), goals: parse(user.goals, []), avatar: avatar_style ? { style: avatar_style, seed: avatar_seed } : null },
    counts: { ...counts, sessions: sessions.n, lastLogin: sessions.last },
    ai: {
      byPurpose, byModel,
      total: byPurpose.reduce((a, r) => a + (r.cost || 0), 0),
      daily: Array.from({ length: 30 }, (_, i) => ({ date: new Date((start + i + 1) * DAY).toISOString().slice(0, 10), value: Number(byDay.get(start + i + 1) || 0) })),
    },
    chats: chats.map((c) => ({ ...c, tracks: parse(c.tracks, []) })),
    projects, documents,
  });
}
