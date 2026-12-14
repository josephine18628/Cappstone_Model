import { test } from "node:test";
import assert from "node:assert/strict";
import { createD1 } from "./helpers/d1.js";
import { projectInsights, readTaskFields } from "../lib/tasks.js";
import * as projectTasks from "../functions/api/projects/[id]/tasks.js";
import * as insights from "../functions/api/projects/[id]/insights.js";
import * as task from "../functions/api/tasks/[id]/index.js";
import * as comments from "../functions/api/tasks/[id]/comments.js";
import * as mine from "../functions/api/tasks/mine.js";

const ama = { id: "u1", name: "Ama", email: "ama@example.com" };
const kofi = { id: "u2", name: "Kofi", email: "kofi@example.com" };
const stranger = { id: "u3", name: "Esi", email: "esi@example.com" };

function setup() {
  const DB = createD1();
  const run = (sql, ...a) => DB.raw.prepare(sql).run(...a);
  for (const u of [ama, kofi, stranger]) run("INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, 'x', 0)", u.id, u.name, u.email);
  run("INSERT INTO projects (id, owner_id, title, description, stage, created_at, updated_at) VALUES ('p1', 'u1', 'Reading tutor', '', 'proposal', ?, ?)", Date.now() - 30 * 86400000, Date.now());
  run("INSERT INTO team_members (owner_id, member_id, joined_at) VALUES ('u1', 'u2', 0)");
  run("INSERT INTO project_members (project_id, email, added_at) VALUES ('p1', 'kofi@example.com', 0)");
  run("INSERT INTO milestones (id, project_id, title, description, due_date, status, created_at, updated_at) VALUES ('m1', 'p1', 'Ethics approval', '', '2027-01-10', 'todo', 0, 0)");
  const env = { DB };
  const call = async (mod, method, { user = ama, body, params = {} } = {}) => {
    const res = await mod[`onRequest${method}`]({ request: new Request("https://k.test/x", { method: method.toUpperCase(), body: body ? JSON.stringify(body) : undefined }), env, data: { user }, params });
    return { status: res.status, body: await res.json() };
  };
  return { DB, env, call };
}

test("readTaskFields validates statuses, people, dates and milestones", () => {
  const ctx = { people: [{ email: "ama@example.com" }], milestones: ["m1"] };
  assert.equal(readTaskFields({ status: "blocked" }, ctx).error, "Unknown status.");
  assert.match(readTaskFields({ assigneeEmail: "x@y.z" }, ctx).error, /Only people on this project/);
  assert.match(readTaskFields({ startDate: "2027-02-01", dueDate: "2027-01-01" }, ctx).error, /start date is after/);
  assert.match(readTaskFields({ milestoneId: "nope" }, ctx).error, /milestones/);
  const ok = readTaskFields({ title: "  Draft   ethics form ", labels: ["IRB", "IRB", "", "writing"], checklist: [{ text: "Consent form" }, { text: "" }] }, ctx).fields;
  assert.equal(ok.title, "Draft ethics form");
  assert.deepEqual(JSON.parse(ok.labels), ["IRB", "writing"]);
  assert.equal(JSON.parse(ok.checklist).length, 1);
});

test("owners and project teammates manage tasks; others can't see them", async () => {
  const { call } = setup();
  const created = await call(projectTasks, "Post", { params: { id: "p1" }, body: { title: "Draft ethics form", assigneeEmail: "kofi@example.com", dueDate: "2027-01-05", milestoneId: "m1", priority: "high", labels: ["IRB"] } });
  assert.equal(created.status, 201);
  const id = created.body.task.id;
  assert.equal((await call(projectTasks, "Get", { user: stranger, params: { id: "p1" } })).status, 404);
  assert.equal((await call(task, "Patch", { user: stranger, params: { id }, body: { status: "done" } })).status, 404);

  // Kofi (a teammate on the project) moves it along and comments
  const moved = await call(task, "Patch", { user: kofi, params: { id }, body: { status: "doing", position: 512 } });
  assert.equal(moved.body.task.status, "doing");
  assert.ok(moved.body.task.startedAt);
  await call(comments, "Post", { user: kofi, params: { id }, body: { body: "Started the consent form" } });
  const done = await call(task, "Patch", { user: kofi, params: { id }, body: { status: "done" } });
  assert.ok(done.body.task.completedAt);

  const detail = await call(task, "Get", { params: { id } });
  assert.equal(detail.body.comments[0].body, "Started the consent form");
  assert.deepEqual(detail.body.activity.map((a) => a.kind), ["completed", "commented", "status", "created"]);

  const list = await call(projectTasks, "Get", { params: { id: "p1" } });
  assert.equal(list.body.tasks[0].comments, 1);
  assert.deepEqual(list.body.labels, ["IRB"]);
  assert.equal(list.body.people.length, 2);

  // Only the owner or the creator can delete
  const another = await call(projectTasks, "Post", { params: { id: "p1" }, body: { title: "Book a supervisor meeting" } });
  assert.equal((await call(task, "Delete", { user: kofi, params: { id: another.body.task.id } })).status, 403);
  assert.equal((await call(task, "Delete", { params: { id: another.body.task.id } })).status, 200);
});

test("my tasks across projects", async () => {
  const { call } = setup();
  await call(projectTasks, "Post", { params: { id: "p1" }, body: { title: "Later", assigneeEmail: "kofi@example.com", dueDate: "2027-03-01" } });
  await call(projectTasks, "Post", { params: { id: "p1" }, body: { title: "Sooner", assigneeEmail: "kofi@example.com", dueDate: "2027-02-01" } });
  await call(projectTasks, "Post", { params: { id: "p1" }, body: { title: "Not mine", assigneeEmail: "ama@example.com" } });
  const r = await call(mine, "Get", { user: kofi });
  assert.deepEqual(r.body.tasks.map((t) => t.title), ["Sooner", "Later"]);
  assert.equal(r.body.tasks[0].projectTitle, "Reading tutor");
});

test("projectInsights: funnel, burn-up, throughput, workload, overdue and deadlines", () => {
  const DAY = 86400000;
  const now = Date.parse("2027-01-15T12:00:00Z");
  const t = (o) => ({ status: "todo", priority: "none", assigneeEmail: null, dueDate: null, createdAt: now - 10 * DAY, completedAt: null, startedAt: null, milestoneId: null, ...o });
  const tasks = [
    t({ id: "a", status: "done", completedAt: now - 2 * DAY, assigneeEmail: "ama@example.com", milestoneId: "m1" }),
    t({ id: "b", status: "review", startedAt: now - 3 * DAY, assigneeEmail: "ama@example.com", milestoneId: "m1" }),
    t({ id: "c", status: "doing", startedAt: now - DAY, dueDate: "2027-01-10", assigneeEmail: "kofi@example.com" }),
    t({ id: "d", dueDate: "2027-01-18", priority: "high" }),
  ];
  const r = projectInsights({ tasks, milestones: [{ id: "m1", title: "Ethics", status: "todo", dueDate: "2027-01-20" }], people: [{ email: "ama@example.com", name: "Ama" }, { email: "kofi@example.com", name: "Kofi" }], activity: [{ created_at: now - DAY }, { created_at: now }], projectCreatedAt: now - 12 * DAY, now });
  assert.deepEqual(r.funnel.map((f) => f.count), [4, 3, 2, 1]);
  assert.equal(r.totals.overdue, 1);
  assert.equal(r.totals.dueThisWeek, 1);
  assert.equal(r.progress, 0.25);
  assert.deepEqual(r.burnup.at(-1), { date: "2027-01-15", scope: 4, done: 1 });
  assert.equal(r.burnup.length, 14, "at least two weeks");
  assert.equal(r.weekly.reduce((a, w) => a + w.count, 0), 1);
  assert.deepEqual(r.workload.map((w) => [w.name, w.open, w.overdue]), [["Ama", 1, 0], ["Kofi", 1, 1], ["Unassigned", 1, 0]]);
  assert.deepEqual(r.upcoming.map((u) => [u.title || u.id, u.days]), [["c", -5], ["d", 3], ["Ethics", 5]]);
  assert.deepEqual(r.milestones[0], { id: "m1", title: "Ethics", status: "todo", startDate: undefined, dueDate: "2027-01-20", tasks: 2, done: 1 });
  assert.equal(r.heatmap.days.reduce((a, b) => a + b, 0), 2);
  assert.deepEqual(r.delivery, { onTime: 0, late: 0, noDue: 1 });
  const late = projectInsights({ tasks: [t({ id: "x", status: "done", dueDate: "2027-01-10", completedAt: Date.parse("2027-01-12T09:00:00Z") }), t({ id: "y", status: "done", dueDate: "2027-01-10", completedAt: Date.parse("2027-01-10T20:00:00Z") })], now });
  assert.deepEqual(late.delivery, { onTime: 1, late: 1, noDue: 0 });
});

test("the insights endpoint", async () => {
  const { call } = setup();
  await call(projectTasks, "Post", { params: { id: "p1" }, body: { title: "One" } });
  const r = await call(insights, "Get", { params: { id: "p1" } });
  assert.equal(r.body.totals.tasks, 1);
  assert.equal(r.body.recent[0].kind, "created");
  assert.equal(r.body.recent[0].title, "One");
});
