// My open tasks across every project I'm on, soonest first (for the dashboard)
import { json } from "../../../lib/auth.js";
import { shapeTask } from "../../../lib/tasks.js";

export async function onRequestGet({ env, data }) {
  const me = data.user;
  const { results } = await env.DB.prepare(
    `SELECT t.*, p.title AS project_title FROM tasks t JOIN projects p ON p.id = t.project_id
     WHERE t.assignee_email = ?1 AND t.status != 'done'
       AND (p.owner_id = ?2 OR EXISTS (SELECT 1 FROM project_members pm JOIN team_members tm ON tm.owner_id = p.owner_id AND tm.member_id = ?2 WHERE pm.project_id = p.id AND pm.email = ?1))
     ORDER BY t.due_date IS NULL, t.due_date, t.position LIMIT 50`,
  ).bind(me.email, me.id).all();
  return json({ tasks: results.map((t) => shapeTask(t, { projectTitle: t.project_title })) });
}
