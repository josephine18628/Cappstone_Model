// Next milestones across every project the user can see (for the dashboard)
import { json } from "../../../lib/auth.js";

export async function onRequestGet({ env, data }) {
  const me = data.user;
  const { results } = await env.DB.prepare(
    `SELECT m.id, m.title, m.due_date, m.status, m.assignee_email, p.id AS project_id, p.title AS project_title FROM milestones m
     JOIN projects p ON p.id = m.project_id
     WHERE m.status != 'done' AND (
       p.owner_id = ?1 OR EXISTS (
         SELECT 1 FROM project_members pm JOIN team_members t ON t.owner_id = p.owner_id AND t.member_id = ?1
         WHERE pm.project_id = p.id AND pm.email = ?2))
     ORDER BY m.due_date IS NULL, m.due_date LIMIT 6`
  ).bind(me.id, me.email).all();
  const { total, done } = await env.DB.prepare(
    `SELECT COUNT(*) AS total, SUM(m.status = 'done') AS done FROM milestones m JOIN projects p ON p.id = m.project_id
     WHERE p.owner_id = ?1 OR EXISTS (SELECT 1 FROM project_members pm JOIN team_members t ON t.owner_id = p.owner_id AND t.member_id = ?1 WHERE pm.project_id = p.id AND pm.email = ?2)`
  ).bind(me.id, me.email).first();
  return json({
    upcoming: results.map((m) => ({ id: m.id, title: m.title, dueDate: m.due_date, status: m.status, assigneeEmail: m.assignee_email, projectId: m.project_id, projectTitle: m.project_title })),
    total: total || 0,
    done: done || 0,
  });
}
