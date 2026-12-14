// Numbers for the project overview: funnel, burn-up, weekly throughput, workload, heatmap, deadlines
import { json } from "../../../../lib/auth.js";
import { visibleProject } from "../../../../lib/team.js";
import { projectPeople, shape as shapeMilestone } from "../../../../lib/milestones.js";
import { shapeTask, projectInsights } from "../../../../lib/tasks.js";

export async function onRequestGet({ env, data, params }) {
  const access = await visibleProject(env, params.id, data.user);
  if (!access) return json({ error: "Project not found." }, 404);
  const id = access.project.id;
  const since = Date.now() - 90 * 86400000;
  const [tasks, milestones, people, activity, recent] = await Promise.all([
    env.DB.prepare("SELECT * FROM tasks WHERE project_id = ?").bind(id).all(),
    env.DB.prepare("SELECT * FROM milestones WHERE project_id = ? ORDER BY due_date IS NULL, due_date").bind(id).all(),
    projectPeople(env, access.project),
    env.DB.prepare("SELECT kind, created_at FROM project_activity WHERE project_id = ? AND created_at > ?").bind(id, since).all(),
    env.DB.prepare(
      `SELECT a.actor, a.kind, a.detail, a.created_at, a.task_id, t.title FROM project_activity a LEFT JOIN tasks t ON t.id = a.task_id
       WHERE a.project_id = ? ORDER BY a.created_at DESC LIMIT 25`,
    ).bind(id).all(),
  ]);
  const insights = projectInsights({
    tasks: tasks.results.map((t) => shapeTask(t)), activity: activity.results, milestones: milestones.results.map(shapeMilestone),
    people, projectCreatedAt: access.project.created_at,
  });
  return json({
    ...insights, people,
    recent: recent.results.map((r) => ({ actor: r.actor, kind: r.kind, detail: JSON.parse(r.detail || "{}"), at: r.created_at, taskId: r.task_id, title: r.title })),
  });
}
