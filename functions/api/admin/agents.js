// Admin: how agents (MCP clients) are used across Kowari
import { json } from "../../../lib/auth.js";
import { notAdmin, rangeFrom } from "../../../lib/admin.js";

const DAY = 86400000;

export async function onRequestGet({ request, env, data }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  const range = rangeFrom(new URL(request.url));
  const { since } = range;
  const all = async (sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results;
  const [totals, connections, tools, people, apps, daily, recent] = await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS calls, SUM(1 - ok) AS failed, COUNT(DISTINCT user_id) AS people, AVG(ms) AS ms FROM agent_calls WHERE created_at > ?").bind(since).first(),
    env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM api_tokens WHERE kind = 'personal' AND revoked_at IS NULL) AS tokens,
         (SELECT COUNT(DISTINCT COALESCE(parent_id, id)) FROM api_tokens WHERE kind IN ('oauth', 'refresh') AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?1)) AS apps`,
    ).bind(Date.now()).first(),
    all("SELECT tool, COUNT(*) AS calls, SUM(1 - ok) AS failed, AVG(ms) AS ms FROM agent_calls WHERE created_at > ? GROUP BY tool ORDER BY calls DESC", since),
    all(`SELECT u.id, u.name, u.email, COUNT(*) AS calls, MAX(c.created_at) AS last_at FROM agent_calls c JOIN users u ON u.id = c.user_id
         WHERE c.created_at > ? GROUP BY u.id ORDER BY calls DESC LIMIT 15`, since),
    all(`SELECT COALESCE(t.name, 'Unknown') AS name, t.kind, COUNT(*) AS calls FROM agent_calls c LEFT JOIN api_tokens t ON t.id = c.token_id
         WHERE c.created_at > ? GROUP BY 1, 2 ORDER BY calls DESC LIMIT 15`, since),
    all(`SELECT CAST(created_at / ${DAY} AS INTEGER) AS day, COUNT(*) AS n FROM agent_calls WHERE created_at > ? GROUP BY day`, since),
    all(`SELECT c.tool, c.ok, c.ms, c.created_at, u.name, t.name AS agent FROM agent_calls c JOIN users u ON u.id = c.user_id LEFT JOIN api_tokens t ON t.id = c.token_id
         ORDER BY c.id DESC LIMIT 25`),
  ]);
  const byDay = new Map(daily.map((r) => [r.day, r.n]));
  const start = Math.floor(since / DAY);
  return json({
    totals: { calls: totals.calls || 0, failed: totals.failed || 0, people: totals.people || 0, ms: Math.round(totals.ms || 0), tokens: connections.tokens, apps: connections.apps },
    daily: Array.from({ length: range.days }, (_, i) => ({ date: new Date((start + i + 1) * DAY).toISOString().slice(0, 10), value: Number(byDay.get(start + i + 1) || 0) })),
    tools, people, apps, recent,
  });
}
