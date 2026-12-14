// Project management: tasks on a project (board, list, timeline, calendar), their comments, the
// project's activity log, and the numbers behind the project overview charts.
import { visibleProject, cleanText, cleanBlock, normalizeEmail } from "./team.js";
import { validDate } from "./milestones.js";

export const TASK_STATUSES = ["todo", "doing", "review", "done"];
export const PRIORITIES = ["none", "low", "medium", "high", "urgent"];
export const MAX_TASKS = 500;
const MAX_LABELS = 8;
const MAX_CHECKLIST = 50;

const parse = (s, fallback) => { try { return JSON.parse(s); } catch { return fallback; } };

export function shapeTask(t, extra = {}) {
  return {
    id: t.id, projectId: t.project_id, milestoneId: t.milestone_id || null, title: t.title, description: t.description || "",
    status: t.status, priority: t.priority, assigneeEmail: t.assignee_email || null, startDate: t.start_date || null, dueDate: t.due_date || null,
    labels: parse(t.labels, []), checklist: parse(t.checklist, []), position: t.position,
    createdBy: t.created_by, createdAt: t.created_at, updatedAt: t.updated_at, startedAt: t.started_at || null, completedAt: t.completed_at || null,
    ...extra,
  };
}

// Owner or a teammate assigned to the task's project
export async function taskAccess(env, taskId, user) {
  const task = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(String(taskId || "")).first();
  if (!task) return null;
  const access = await visibleProject(env, task.project_id, user);
  return access ? { task, ...access } : null;
}

// Validated fields from a request body. Returns { fields } (column → value) or { error }.
// `people` are those who can be made responsible; `milestones` the project's milestone ids.
export function readTaskFields(body, { people = [], milestones = [] } = {}) {
  const out = {};
  if (body.title !== undefined) {
    out.title = cleanText(body.title, 200);
    if (!out.title) return { error: "Give the task a title." };
  }
  if (body.description !== undefined) out.description = cleanBlock(body.description, 5000);
  if (body.status !== undefined) {
    if (!TASK_STATUSES.includes(body.status)) return { error: "Unknown status." };
    out.status = body.status;
  }
  if (body.priority !== undefined) {
    if (!PRIORITIES.includes(body.priority)) return { error: "Unknown priority." };
    out.priority = body.priority;
  }
  if (body.assigneeEmail !== undefined) {
    const email = body.assigneeEmail ? normalizeEmail(body.assigneeEmail) : null;
    if (email && !people.some((p) => p.email === email)) return { error: "Only people on this project can be assigned." };
    out.assignee_email = email;
  }
  for (const [key, column] of [["startDate", "start_date"], ["dueDate", "due_date"]]) {
    if (body[key] === undefined) continue;
    out[column] = body[key] ? validDate(body[key]) : null;
    if (body[key] && !out[column]) return { error: "That date isn't valid." };
  }
  if (body.milestoneId !== undefined) {
    if (body.milestoneId && !milestones.includes(body.milestoneId)) return { error: "Pick one of this project's milestones." };
    out.milestone_id = body.milestoneId || null;
  }
  if (body.labels !== undefined) {
    const labels = [...new Set((Array.isArray(body.labels) ? body.labels : []).map((l) => cleanText(String(l), 30)).filter(Boolean))].slice(0, MAX_LABELS);
    out.labels = JSON.stringify(labels);
  }
  if (body.checklist !== undefined) {
    const items = (Array.isArray(body.checklist) ? body.checklist : []).slice(0, MAX_CHECKLIST)
      .map((c) => ({ id: typeof c.id === "string" && /^[\w-]{1,40}$/.test(c.id) ? c.id : crypto.randomUUID().slice(0, 8), text: cleanText(String(c.text || ""), 200), done: Boolean(c.done) }))
      .filter((c) => c.text);
    out.checklist = JSON.stringify(items);
  }
  if (body.position !== undefined) {
    const p = Number(body.position);
    if (!Number.isFinite(p)) return { error: "Invalid position." };
    out.position = p;
  }
  const start = out.start_date !== undefined ? out.start_date : body._currentStart;
  const due = out.due_date !== undefined ? out.due_date : body._currentDue;
  if (start && due && start > due) return { error: "The start date is after the due date." };
  return { fields: out };
}

// Record what happened, for the task's history and the project feed
export async function logActivity(env, { projectId, taskId = null, user, actor, kind, detail = {} }) {
  await env.DB.prepare("INSERT INTO project_activity (project_id, task_id, user_id, actor, kind, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(projectId, taskId, user ? user.id : null, actor || (user ? user.name : "Someone"), kind, JSON.stringify(detail), Date.now()).run();
}

// What changed between a task and its new fields, as activity entries
export function describeChanges(task, fields, people) {
  const name = (email) => (people.find((p) => p.email === email) || {}).name || email;
  const out = [];
  if (fields.status !== undefined && fields.status !== task.status) out.push({ kind: fields.status === "done" ? "completed" : "status", detail: { from: task.status, to: fields.status } });
  if (fields.assignee_email !== undefined && fields.assignee_email !== task.assignee_email) out.push({ kind: "assigned", detail: { to: fields.assignee_email ? name(fields.assignee_email) : null } });
  if (fields.due_date !== undefined && fields.due_date !== task.due_date) out.push({ kind: "due", detail: { from: task.due_date, to: fields.due_date } });
  if (fields.title !== undefined && fields.title !== task.title) out.push({ kind: "renamed", detail: { from: task.title, to: fields.title } });
  if (fields.priority !== undefined && fields.priority !== task.priority) out.push({ kind: "priority", detail: { to: fields.priority } });
  return out;
}

// ---------- insights for the overview ----------

const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const dayNum = (isoDate) => Math.floor(Date.parse(isoDate + "T00:00:00Z") / DAY);

// tasks: shaped tasks; activity: rows { kind, created_at }; milestones: shaped; people: [{ email, name }]
export function projectInsights({ tasks, activity = [], milestones = [], people = [], projectCreatedAt, now = Date.now() }) {
  const today = iso(now);
  const open = tasks.filter((t) => t.status !== "done");
  const done = tasks.filter((t) => t.status === "done");
  const overdue = open.filter((t) => t.dueDate && t.dueDate < today);
  const weekAhead = iso(now + 7 * DAY);
  const counts = Object.fromEntries(TASK_STATUSES.map((s) => [s, tasks.filter((t) => t.status === s).length]));

  // Funnel: how far work gets
  const started = tasks.filter((t) => t.status !== "todo" || t.startedAt).length;
  const reviewed = tasks.filter((t) => t.status === "review" || t.status === "done").length;
  const funnel = [
    { stage: "Planned", count: tasks.length },
    { stage: "Started", count: started },
    { stage: "In review", count: reviewed },
    { stage: "Done", count: done.length },
  ];

  // Burn-up: tasks in scope vs done, per day, over the project so far (14 to 120 days)
  const first = Math.min(projectCreatedAt || now, ...tasks.map((t) => t.createdAt));
  const endDay = Math.floor(now / DAY);
  // At least two weeks, so a new project still has a line to read
  const startDay = Math.max(Math.min(Math.floor(first / DAY), endDay - 13), endDay - 119);
  const burnup = [];
  for (let d = startDay; d <= endDay; d++) {
    const end = (d + 1) * DAY;
    burnup.push({
      date: iso(d * DAY),
      scope: tasks.filter((t) => t.createdAt < end).length,
      done: tasks.filter((t) => t.completedAt && t.completedAt < end).length,
    });
  }

  // Completed per week, last 12 weeks (weeks start on Monday)
  const monday = (ms) => { const d = new Date(ms); const back = (d.getUTCDay() + 6) % 7; return Math.floor(ms / DAY) - back; };
  const thisWeek = monday(now);
  const weekly = Array.from({ length: 12 }, (_, i) => {
    const from = (thisWeek - (11 - i) * 7) * DAY;
    return { week: iso(from), count: done.filter((t) => t.completedAt >= from && t.completedAt < from + 7 * DAY).length };
  });

  // Workload per person (and unassigned)
  const workload = [...people.map((p) => ({ email: p.email, name: p.name, avatar: p.avatar })), { email: null, name: "Unassigned" }].map((p) => {
    const mine = tasks.filter((t) => (t.assigneeEmail || null) === p.email);
    return { ...p, open: mine.filter((t) => t.status !== "done").length, overdue: mine.filter((t) => t.status !== "done" && t.dueDate && t.dueDate < today).length, done: mine.filter((t) => t.status === "done").length };
  }).filter((p) => p.email || p.open);

  // Activity heatmap: events per day, last 12 weeks, Monday-first columns
  const heatStart = thisWeek - 11 * 7;
  const heat = Array.from({ length: 12 * 7 }, () => 0);
  for (const a of activity) {
    const d = Math.floor(a.created_at / DAY) - heatStart;
    if (d >= 0 && d < heat.length) heat[d]++;
  }
  const heatmap = { start: iso(heatStart * DAY), days: heat };

  // Coming up: open tasks and milestones due in the next three weeks, plus anything overdue
  const horizon = iso(now + 21 * DAY);
  const upcoming = [
    ...open.filter((t) => t.dueDate && t.dueDate <= horizon).map((t) => ({ kind: "task", id: t.id, title: t.title, date: t.dueDate, assigneeEmail: t.assigneeEmail, priority: t.priority })),
    ...milestones.filter((m) => m.status !== "done" && m.dueDate && m.dueDate <= horizon).map((m) => ({ kind: "milestone", id: m.id, title: m.title, date: m.dueDate })),
  ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 12).map((u) => ({ ...u, days: dayNum(u.date) - dayNum(today) }));

  const milestoneProgress = milestones.map((m) => {
    const mine = tasks.filter((t) => t.milestoneId === m.id);
    return { id: m.id, title: m.title, status: m.status, startDate: m.startDate, dueDate: m.dueDate, tasks: mine.length, done: mine.filter((t) => t.status === "done").length };
  });

  const priorities = PRIORITIES.map((p) => ({ priority: p, open: open.filter((t) => t.priority === p).length }));

  // Delivery: finished tasks that had a due date, on time (by the end of that day) or late
  const dueDone = done.filter((t) => t.dueDate && t.completedAt);
  const onTime = dueDone.filter((t) => iso(t.completedAt) <= t.dueDate).length;
  const delivery = { onTime, late: dueDone.length - onTime, noDue: done.length - dueDone.length };

  return {
    totals: { tasks: tasks.length, open: open.length, done: done.length, overdue: overdue.length, dueThisWeek: open.filter((t) => t.dueDate && t.dueDate >= today && t.dueDate <= weekAhead).length, doneThisWeek: weekly[11].count },
    progress: tasks.length ? done.length / tasks.length : 0,
    counts, funnel, burnup, weekly, workload, heatmap, upcoming, milestones: milestoneProgress, priorities, delivery,
  };
}
