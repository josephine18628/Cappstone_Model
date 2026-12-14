// Recent unread messages that mention me, across my projects (for the dashboard)
import { json } from "../../../lib/auth.js";
import { plainText } from "../../../lib/messages.js";

export async function onRequestGet({ env, data }) {
  const me = data.user;
  const { results } = await env.DB.prepare(
    `SELECT m.id, m.project_id, m.body, m.created_at, u.name, p.title AS project_title FROM project_messages m
     JOIN projects p ON p.id = m.project_id LEFT JOIN users u ON u.id = m.user_id
     LEFT JOIN project_reads r ON r.project_id = m.project_id AND r.user_id = ?1
     WHERE m.mentions LIKE ?2 AND m.deleted_at IS NULL AND (m.user_id IS NULL OR m.user_id != ?1) AND m.created_at > COALESCE(r.last_read_at, 0)
       AND (p.owner_id = ?1 OR EXISTS (SELECT 1 FROM project_members pm JOIN team_members t ON t.owner_id = p.owner_id AND t.member_id = ?1 WHERE pm.project_id = p.id AND pm.email = ?3))
     ORDER BY m.created_at DESC LIMIT 20`,
  ).bind(me.id, `%"${me.email.replace(/[%_"]/g, "")}"%`, me.email).all();
  return json({ mentions: results.map((m) => ({ id: m.id, projectId: m.project_id, projectTitle: m.project_title, from: m.name || "Someone", text: plainText(m.body).slice(0, 200), at: m.created_at })) });
}
