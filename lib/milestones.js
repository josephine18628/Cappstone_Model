// Milestones belong to a project; the owner and assigned teammates can all plan and update them.
import { visibleProject, cleanText, cleanBlock, normalizeEmail } from "./team.js";
import { avatarOf } from "./auth.js";

export const STATUSES = ["todo", "doing", "done"];

export const validDate = (d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) ? d : null;

// The standard capstone path, as shares of the time before the final deadline
export const TEMPLATE = [
  { title: "Topic selection", share: 0.08, description: "Choose and validate your project idea with your supervisor." },
  { title: "Project proposal", share: 0.18, description: "Problem statement, objectives, scope and plan." },
  { title: "Literature review", share: 0.35, description: "Survey existing work and identify the gap you'll address." },
  { title: "Methodology", share: 0.45, description: "Design your approach, tools and evaluation." },
  { title: "Build / data collection", share: 0.65, description: "Implement, run experiments or collect data." },
  { title: "Analysis & results", share: 0.78, description: "Analyse what you found and draw conclusions." },
  { title: "Full draft", share: 0.9, description: "Complete draft of the report for supervisor feedback." },
  { title: "Final report & defense", share: 1, description: "Submit the final report and present your work." },
];

// People who can be made responsible: the owner and teammates assigned to the project
export async function projectPeople(env, project) {
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.avatar_style, u.avatar_seed FROM users u WHERE u.id = ?1
     UNION
     SELECT u.id, u.email, u.name, u.avatar_style, u.avatar_seed FROM project_members pm JOIN users u ON u.email = pm.email
       JOIN team_members t ON t.owner_id = ?1 AND t.member_id = u.id WHERE pm.project_id = ?2`
  ).bind(project.owner_id, project.id).all();
  return results.map((r) => ({ email: r.email, name: r.name, avatar: avatarOf(r) }));
}

export async function milestoneAccess(env, milestoneId, user) {
  const m = await env.DB.prepare("SELECT * FROM milestones WHERE id = ?").bind(milestoneId).first();
  if (!m) return null;
  const access = await visibleProject(env, m.project_id, user);
  return access ? { milestone: m, ...access } : null;
}

// Returns { fields } or { error } so bad input is rejected rather than silently cleared
export function readFields(body, people) {
  const out = {};
  if (body.title !== undefined) out.title = cleanText(body.title, 140);
  if (body.description !== undefined) out.description = cleanBlock(body.description, 1000);
  if (body.dueDate !== undefined) {
    out.due_date = body.dueDate ? validDate(body.dueDate) : null;
    if (body.dueDate && !out.due_date) return { error: "That date isn't valid." };
  }
  if (body.startDate !== undefined) {
    out.start_date = body.startDate ? validDate(body.startDate) : null;
    if (body.startDate && !out.start_date) return { error: "That start date isn't valid." };
  }
  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status)) return { error: "Unknown status." };
    out.status = body.status;
  }
  if (body.assigneeEmail !== undefined) {
    const email = body.assigneeEmail ? normalizeEmail(body.assigneeEmail) : null;
    if (email && !people.some((p) => p.email === email)) return { error: "Only people on this project can be responsible." };
    out.assignee_email = email;
  }
  return { fields: out };
}

export const shape = (m) => ({
  id: m.id, projectId: m.project_id, title: m.title, description: m.description, startDate: m.start_date || null, dueDate: m.due_date,
  status: m.status, assigneeEmail: m.assignee_email, completedAt: m.completed_at, updatedAt: m.updated_at,
});
