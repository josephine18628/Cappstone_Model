import { test } from "node:test";
import assert from "node:assert/strict";
import { createD1 } from "./helpers/d1.js";
import { isAdmin, rangeFrom } from "../lib/admin.js";
import { onRequestGet as overview } from "../functions/api/admin/overview.js";
import { onRequestGet as users } from "../functions/api/admin/users/index.js";
import { onRequestGet as person } from "../functions/api/admin/users/[id]/index.js";
import { onRequestPatch as editSchool, onRequestDelete as removeSchool } from "../functions/api/admin/schools/[id].js";

const DAY = 86400000;
const now = Date.now();
const admin = { id: "u-admin", name: "Andrew Q", email: "Admin@Example.com" };
const student = { id: "u-ama", name: "Ama Mensah", email: "ama@example.com" };

function seed() {
  const DB = createD1();
  const run = (sql, ...a) => DB.raw.prepare(sql).run(...a);
  for (const [u, created] of [[admin, now - 40 * DAY], [student, now - 2 * DAY]]) {
    run("INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, 'x', ?)", u.id, u.name, u.email, created);
  }
  run("UPDATE users SET last_seen_at = ? WHERE id = ?", now - 3600000, student.id);
  run("INSERT INTO schools (id, name, name_key, country, source, created_by, created_at) VALUES (7, 'Kumasi Tech Instiute', 'kumasi tech instiute', 'Ghana', 'user', ?, ?)", student.id, now - DAY);
  run("INSERT INTO user_profiles (user_id, role, school_id, interests, goals, updated_at) VALUES (?, 'student', 7, '[\"edtech\"]', '[]', ?)", student.id, now);
  run("INSERT INTO idea_chats (id, user_id, mode, tracks, title, status, created_at, updated_at) VALUES ('c1', ?, 'find', '[\"applied\"]', 'Reading in Twi', 'ideas', ?, ?)", student.id, now - DAY, now - DAY);
  run("INSERT INTO idea_messages (chat_id, role, content, data, created_at) VALUES ('c1', 'research', 'Found 10 ideas', ?, ?)", JSON.stringify({ kind: "search", batch: 1, stats: { papers: 48, read: 12 }, gaps: [{}, {}], ms: 140000 }), now - DAY);
  for (const [purpose, model, cost, when] of [["coach", "@cf/zai-org/glm-4.7-flash", 0.002, now - DAY], ["ideas:synth", "@cf/openai/gpt-oss-120b", 0.05, now - DAY], ["voice", "@cf/openai/whisper-large-v3-turbo", 0.001, now - DAY], ["agent", "@cf/zai-org/glm-4.7-flash", 0.0005, now - DAY], ["coach", "@cf/zai-org/glm-4.7-flash", 0.5, now - 45 * DAY]]) {
    run("INSERT INTO ai_usage (user_id, chat_id, purpose, model, input_tokens, output_tokens, cost_usd, created_at) VALUES (?, 'c1', ?, ?, 100, 50, ?, ?)", student.id, purpose, model, cost, when);
  }
  return DB;
}

const env = (DB) => ({ DB, ADMIN_EMAILS: "someone@else.org, admin@example.com" });
const call = async (fn, { DB, user = admin, url = "https://k.test/api/admin/overview", params = {}, method = "GET", body } = {}) => {
  const res = await fn({ request: new Request(url, { method, body: body ? JSON.stringify(body) : undefined }), env: env(DB), data: { user }, params });
  return { status: res.status, body: await res.json() };
};

test("only people listed in ADMIN_EMAILS are admins (case-insensitive)", () => {
  assert.equal(isAdmin({ ADMIN_EMAILS: "a@x.com, Admin@Example.com" }, { email: "admin@example.COM" }), true);
  assert.equal(isAdmin({ ADMIN_EMAILS: "a@x.com" }, { email: "b@x.com" }), false);
  assert.equal(isAdmin({}, { email: "a@x.com" }), false);
  assert.deepEqual(rangeFrom(new URL("https://k.test/?days=13")).days, 30);
  assert.deepEqual(rangeFrom(new URL("https://k.test/?days=7")).days, 7);
});

test("admin endpoints are invisible to everyone else", async () => {
  const DB = seed();
  for (const fn of [overview, users]) assert.equal((await call(fn, { DB, user: student })).status, 404);
  assert.equal((await call(person, { DB, user: student, params: { id: admin.id } })).status, 404);
  assert.equal((await call(removeSchool, { DB, user: student, params: { id: "7" }, method: "DELETE" })).status, 404);
});

test("the overview counts people, research and AI cost in the chosen range", async () => {
  const { status, body } = await call(overview, { DB: seed(), url: "https://k.test/api/admin/overview?days=30" });
  assert.equal(status, 200);
  assert.equal(body.kpis.users, 2);
  assert.equal(body.kpis.newUsers, 1, "the admin joined 40 days ago");
  assert.equal(body.kpis.active, 1);
  assert.equal(body.kpis.runs, 1);
  assert.equal(Math.round(body.kpis.aiCost * 10000), 535, "the 45-day-old call is outside the range");
  assert.equal(Math.round(body.kpis.aiCostAll * 10000), 5535);
  assert.equal(body.daily.cost.length, 30);
  assert.equal(Math.round(body.daily.cost.reduce((a, d) => a + d.value, 0) * 10000), 535);
  assert.deepEqual(body.byPurpose.map((p) => p.purpose), ["ideas", "coach", "voice"], "the research pipeline's steps roll up into one feature");
  assert.equal(body.topUsers[0].name, "Ama Mensah");
  assert.equal(body.recentRuns[0].stats.papers, 48);
  assert.equal(body.recentRuns[0].gaps, 2);
  assert.equal(body.addedSchools[0].added_by, "Ama Mensah");
});

test("users can be searched and opened in full", async () => {
  const DB = seed();
  const list = await call(users, { DB, url: "https://k.test/api/admin/users?q=kumasi&sort=cost" });
  assert.deepEqual(list.body.users.map((u) => u.name), ["Ama Mensah"]);
  assert.equal(list.body.users[0].chats, 1);
  const one = await call(person, { DB, params: { id: student.id } });
  assert.equal(one.status, 200);
  assert.equal(one.body.user.school, "Kumasi Tech Instiute");
  assert.deepEqual(one.body.user.interests, ["edtech"]);
  assert.equal(one.body.chats[0].runs, 1);
  assert.deepEqual(one.body.chats[0].tracks, ["applied"]);
  assert.equal(Math.round(one.body.ai.total * 10000), 5535);
  assert.equal(one.body.ai.daily.length, 30);
  assert.equal((await call(person, { DB, params: { id: "nobody" } })).status, 404);
});

test("admins can fix or remove schools people added, but not the dataset's", async () => {
  const DB = seed();
  DB.raw.prepare("INSERT INTO schools (id, name, name_key, country, source) VALUES (8, 'Ashesi University', 'ashesi university', 'Ghana', 'dataset')").run();
  const fixed = await call(editSchool, { DB, params: { id: "7" }, method: "PATCH", body: { name: "Kumasi Technical  Institute" } });
  assert.equal(fixed.status, 200);
  assert.equal(DB.raw.prepare("SELECT name, name_key FROM schools WHERE id = 7").get().name_key, "kumasi technical institute");
  assert.equal((await call(editSchool, { DB, params: { id: "8" }, method: "PATCH", body: { name: "Renamed" } })).status, 404);
  assert.equal((await call(removeSchool, { DB, params: { id: "8" }, method: "DELETE" })).status, 404);
  assert.equal((await call(removeSchool, { DB, params: { id: "7" }, method: "DELETE" })).status, 200);
  assert.equal(DB.raw.prepare("SELECT school_id FROM user_profiles WHERE user_id = ?").get(student.id).school_id, null, "the student keeps their profile");
});
