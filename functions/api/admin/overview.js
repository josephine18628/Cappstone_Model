// Admin overview: everything happening across Kowari for a date range (?days=7|30|90|365)
import { json } from "../../../lib/auth.js";
import { notAdmin, rangeFrom } from "../../../lib/admin.js";

const DAY = 86400000;
// The research pipeline's steps (plan, screen, agent, gaps, writers, present) roll up into one feature

// One value per day in the range (days with nothing count as 0), oldest first
function daily(rows, { since, days }, key = "n") {
  const byDay = new Map(rows.map((r) => [r.day, r[key]]));
  const start = Math.floor(since / DAY);
  return Array.from({ length: days }, (_, i) => {
    const day = start + i + 1;
    return { date: new Date(day * DAY).toISOString().slice(0, 10), value: Number(byDay.get(day) || 0) };
  });
}

export async function onRequestGet({ request, env, data }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  const range = rangeFrom(new URL(request.url));
  const { since } = range;
  const prev = since - (range.end - since);
  const one = (sql, ...args) => env.DB.prepare(sql).bind(...args).first();
  const all = async (sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results;
  const day = `CAST(created_at / ${DAY} AS INTEGER)`;

  const [
    users, onboarded, newUsers, newUsersPrev, active, activePrev,
    chats, runs, runsPrev, ideas, saved, projects, projectsFromIdeas, documents, files, diagrams,
    aiNow, aiPrev, aiAll,
    signupsDaily, costDaily, runsDaily, activeDaily,
    byModel, byPurpose, topUsers, recentRuns, schools, addedSchools, roles,
  ] = await Promise.all([
    one("SELECT COUNT(*) AS n FROM users"),
    one("SELECT COUNT(*) AS n FROM users WHERE onboarded_at IS NOT NULL"),
    one("SELECT COUNT(*) AS n FROM users WHERE created_at > ?", since),
    one("SELECT COUNT(*) AS n FROM users WHERE created_at > ? AND created_at <= ?", prev, since),
    one("SELECT COUNT(*) AS n FROM users WHERE last_seen_at > ?", since),
    one("SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE created_at > ? AND created_at <= ?", prev, since),
    one("SELECT COUNT(*) AS n FROM idea_chats WHERE created_at > ?", since),
    one("SELECT COUNT(*) AS n FROM idea_messages WHERE role = 'research' AND created_at > ?", since),
    one("SELECT COUNT(*) AS n FROM idea_messages WHERE role = 'research' AND created_at > ? AND created_at <= ?", prev, since),
    one("SELECT COUNT(*) AS n FROM ideas WHERE created_at > ?", since),
    one("SELECT COUNT(*) AS n FROM ideas WHERE status IN ('liked', 'chosen')"),
    one("SELECT COUNT(*) AS n FROM projects"),
    one("SELECT COUNT(*) AS n FROM projects WHERE idea IS NOT NULL"),
    one("SELECT COUNT(*) AS n FROM documents"),
    one("SELECT COUNT(*) AS n FROM files"),
    one("SELECT COUNT(*) AS n FROM diagrams"),
    one("SELECT COUNT(*) AS calls, COALESCE(SUM(cost_usd), 0) AS cost, COALESCE(SUM(input_tokens), 0) AS input, COALESCE(SUM(output_tokens), 0) AS output FROM ai_usage WHERE created_at > ?", since),
    one("SELECT COALESCE(SUM(cost_usd), 0) AS cost FROM ai_usage WHERE created_at > ? AND created_at <= ?", prev, since),
    one("SELECT COUNT(*) AS calls, COALESCE(SUM(cost_usd), 0) AS cost FROM ai_usage"),
    all(`SELECT ${day} AS day, COUNT(*) AS n FROM users WHERE created_at > ? GROUP BY day`, since),
    all(`SELECT ${day} AS day, SUM(cost_usd) AS n FROM ai_usage WHERE created_at > ? GROUP BY day`, since),
    all(`SELECT ${day} AS day, COUNT(*) AS n FROM idea_messages WHERE role = 'research' AND created_at > ? GROUP BY day`, since),
    // Activity per day: anyone who used AI, signed in, or edited a document that day
    all(`SELECT day, COUNT(DISTINCT user_id) AS n FROM (
           SELECT ${day} AS day, user_id FROM ai_usage WHERE created_at > ?1 AND user_id IS NOT NULL
           UNION ALL SELECT ${day} AS day, user_id FROM sessions WHERE created_at > ?1
         ) GROUP BY day`, since),
    all("SELECT model, COUNT(*) AS calls, SUM(input_tokens) AS input, SUM(output_tokens) AS output, SUM(cost_usd) AS cost FROM ai_usage WHERE created_at > ? GROUP BY model ORDER BY cost DESC", since),
    all(`SELECT CASE WHEN purpose LIKE 'ideas:%' OR purpose IN ('plan', 'screen', 'agent', 'gaps', 'present') THEN 'ideas' ELSE purpose END AS purpose, COUNT(*) AS calls, SUM(input_tokens) AS input, SUM(output_tokens) AS output, SUM(cost_usd) AS cost
         FROM ai_usage WHERE created_at > ? GROUP BY 1 ORDER BY cost DESC`, since),
    all(`SELECT u.id, u.name, u.email, COUNT(*) AS calls, SUM(a.cost_usd) AS cost, MAX(a.created_at) AS last_at
         FROM ai_usage a JOIN users u ON u.id = a.user_id WHERE a.created_at > ? GROUP BY u.id ORDER BY cost DESC LIMIT 10`, since),
    all(`SELECT m.id, m.chat_id, m.content, m.data, m.created_at, c.title, u.name AS user_name, u.id AS user_id,
           (SELECT COUNT(*) FROM ideas i WHERE i.chat_id = m.chat_id AND i.batch = json_extract(m.data, '$.batch')) AS idea_count,
           (SELECT COALESCE(SUM(cost_usd), 0) FROM ai_usage a WHERE a.chat_id = m.chat_id) AS chat_cost
         FROM idea_messages m JOIN idea_chats c ON c.id = m.chat_id JOIN users u ON u.id = c.user_id
         WHERE m.role = 'research' ORDER BY m.id DESC LIMIT 12`),
    all(`SELECT s.name, s.country, COUNT(*) AS users FROM user_profiles p JOIN schools s ON s.id = p.school_id GROUP BY s.id ORDER BY users DESC LIMIT 10`),
    all(`SELECT s.id, s.name, s.country, s.created_at, u.name AS added_by,
           (SELECT COUNT(*) FROM user_profiles p WHERE p.school_id = s.id) AS users
         FROM schools s LEFT JOIN users u ON u.id = s.created_by WHERE s.source = 'user' ORDER BY s.created_at DESC LIMIT 50`),
    all("SELECT role, COUNT(*) AS n FROM user_profiles GROUP BY role ORDER BY n DESC"),
  ]);

  const parse = (s) => { try { return JSON.parse(s); } catch { return {}; } };
  return json({
    range: { days: range.days, since },
    kpis: {
      users: users.n, newUsers: newUsers.n, newUsersPrev: newUsersPrev.n, onboarded: onboarded.n,
      active: active.n, activePrev: activePrev.n,
      chats: chats.n, runs: runs.n, runsPrev: runsPrev.n, ideas: ideas.n, saved: saved.n,
      projects: projects.n, projectsFromIdeas: projectsFromIdeas.n, documents: documents.n, files: files.n, diagrams: diagrams.n,
      aiCost: aiNow.cost, aiCostPrev: aiPrev.cost, aiCalls: aiNow.calls, aiInput: aiNow.input, aiOutput: aiNow.output,
      aiCostAll: aiAll.cost, aiCallsAll: aiAll.calls,
    },
    daily: {
      signups: daily(signupsDaily, range),
      cost: daily(costDaily, range),
      runs: daily(runsDaily, range),
      active: daily(activeDaily, range),
    },
    byModel, byPurpose, topUsers,
    recentRuns: recentRuns.map((r) => {
      const d = parse(r.data);
      return { chatId: r.chat_id, title: r.title, userId: r.user_id, userName: r.user_name, at: r.created_at, summary: r.content, kind: d.kind, stats: d.stats || null, gaps: (d.gaps || []).length, ideas: r.idea_count, ms: d.ms || null, chatCost: r.chat_cost };
    }),
    schools, addedSchools, roles,
  });
}
