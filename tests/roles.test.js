import { test } from "node:test";
import assert from "node:assert/strict";
import { createD1 } from "./helpers/d1.js";
import { featuresFor, gateFor, clearFeatureCache, DEFAULTS } from "../lib/features.js";
import { onRequest as middleware } from "../functions/_middleware.js";
import * as roles from "../functions/api/admin/roles.js";
import * as access from "../functions/api/admin/users/[id]/access.js";
import * as members from "../functions/api/projects/[id]/members.js";
import * as reviews from "../functions/api/documents/[id]/reviews.js";
import * as review from "../functions/api/reviews/[id].js";
import * as tags from "../functions/api/review-tags/index.js";
import * as projectReviews from "../functions/api/projects/[id]/reviews.js";
import * as notes from "../functions/api/projects/[id]/notes.js";
import * as note from "../functions/api/notes/[id]/index.js";
import * as documents from "../functions/api/documents/index.js";
import { handleMessage } from "../lib/mcp/server.js";
import { sha256 } from "../lib/auth.js";

const admin = { id: "a0", name: "Admin", email: "admin@kowari.test" };
const ama = { id: "u1", name: "Ama", email: "ama@example.com" };
const dr = { id: "u2", name: "Dr. Mensah", email: "mensah@ashesi.edu.gh" };
const kofi = { id: "u3", name: "Kofi", email: "kofi@example.com" };

function setup() {
  clearFeatureCache();
  const DB = createD1();
  const run = (sql, ...a) => DB.raw.prepare(sql).run(...a);
  for (const u of [admin, ama, dr, kofi]) run("INSERT INTO users (id, name, email, password_hash, created_at, onboarded_at) VALUES (?, ?, ?, 'x', 0, 1)", u.id, u.name, u.email);
  run("INSERT INTO user_profiles (user_id, role, updated_at) VALUES ('u1', 'student', 0), ('u2', 'supervisor', 0), ('u3', 'student', 0)");
  run("INSERT INTO projects (id, owner_id, title, description, stage, created_at, updated_at) VALUES ('p1', 'u1', 'Tutor', '', 'proposal', 0, 0)");
  run("INSERT INTO team_members (owner_id, member_id, joined_at) VALUES ('u1', 'u2', 0), ('u1', 'u3', 0)");
  run("INSERT INTO project_members (project_id, email, added_at) VALUES ('p1', 'kofi@example.com', 0)");
  run("INSERT INTO documents (id, owner_id, project_id, title, template, created_at, updated_at) VALUES ('d1', 'u1', 'p1', 'Proposal', 'ashesi', 0, 0)");
  const env = { DB, ADMIN_EMAILS: admin.email };
  const call = async (mod, method, { user = ama, body, params = {}, query = "" } = {}) => {
    const res = await mod[`onRequest${method}`]({ request: new Request(`https://k.test/x${query}`, { method: method.toUpperCase(), body: body ? JSON.stringify(body) : undefined }), env, data: { user }, params });
    return { status: res.status, body: await res.json() };
  };
  return { DB, env, call, run };
}

test("features: role presets, global switches, personal exceptions, admins", async () => {
  const { env, run } = setup();
  assert.equal((await featuresFor(env, ama)).reviews, false, "students don't review");
  assert.equal((await featuresFor(env, dr)).reviews, true, "supervisors do");
  assert.equal((await featuresFor(env, dr)).ideas, DEFAULTS.supervisor.ideas);
  run("INSERT INTO feature_flags (feature, state, updated_at) VALUES ('latex', 'off', 0)");
  run("INSERT INTO user_features (user_id, feature, enabled, created_at) VALUES ('u1', 'latex', 1, 0), ('u1', 'notes', 0, 0)");
  clearFeatureCache();
  const f = await featuresFor(env, ama, { explain: true });
  assert.equal(f.features.latex, false, "off for everyone beats a personal allow");
  assert.equal(f.features.notes, false);
  assert.equal(f.why.notes, "blocked for this person");
  assert.equal((await featuresFor(env, admin)).latex, true, "admins keep everything");
  assert.equal(gateFor("/api/projects/p1/notes"), "notes");
  assert.equal(gateFor("/settings"), null);
  assert.equal(gateFor("/agents"), "agents");
});

test("the middleware enforces gates on APIs and pages", async () => {
  const { env, DB } = setup();
  const token = "tok-ama";
  DB.raw.prepare("INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, 'u1', ?, 0)").run(await sha256(token), Date.now() + 1e7);
  DB.raw.prepare("INSERT INTO user_features (user_id, feature, enabled, created_at) VALUES ('u1', 'ideas', 0, 0)").run();
  clearFeatureCache();
  const go = (path, method = "GET") => middleware({ request: new Request(`https://k.test${path}`, { method, headers: { Cookie: `__Host-kowari_session=${token}`, Origin: "https://k.test" } }), env, data: {}, next: async () => new Response("ok"), waitUntil: () => {} });
  const api = await go("/api/ideas");
  assert.equal(api.status, 403);
  assert.match((await api.json()).error, /Idea Coach isn't available/);
  const page = await go("/ideas");
  assert.equal(page.status, 302);
  assert.match(page.headers.get("Location"), /\/dashboard\?unavailable=ideas/);
  assert.equal((await go("/api/documents")).status, 200, "other features still work");
});

test("admins edit presets and per-person access", async () => {
  const { call } = setup();
  assert.equal((await call(roles, "Get", { user: ama })).status, 404);
  const r = await call(roles, "Get", { user: admin });
  assert.equal(r.body.presets.supervisor.reviews, true);
  assert.equal(r.body.people.student, 2);
  await call(roles, "Put", { user: admin, body: { role: "student", feature: "messages", enabled: false } });
  assert.equal((await call(access, "Get", { user: admin, params: { id: "u3" } })).body.features.messages, false);
  const allowed = await call(access, "Put", { user: admin, params: { id: "u3" }, body: { feature: "messages", value: "allow" } });
  assert.equal(allowed.body.features.messages, true);
  assert.equal(allowed.body.why.messages, "allowed for this person");
  const promoted = await call(access, "Put", { user: admin, params: { id: "u3" }, body: { role: "supervisor" } });
  assert.equal(promoted.body.role, "supervisor");
  assert.equal(promoted.body.features.reviews, true);
  await call(roles, "Put", { user: admin, body: { feature: "agents", state: "off" } });
  assert.equal((await call(access, "Get", { user: admin, params: { id: "u1" } })).body.features.agents, false);
});

test("a student adds their supervisor, who reviews documents with their own tags", async () => {
  const { call } = setup();
  assert.equal((await call(members, "Post", { params: { id: "p1" }, body: { email: dr.email, role: "supervisor" } })).status, 200);
  // Kofi is a teammate, not a supervisor: he can read reviews but not write them
  assert.equal((await call(reviews, "Post", { user: kofi, params: { id: "d1" }, body: { verdict: "comment", body: "x" } })).status, 403);
  const tag = await call(tags, "Post", { user: dr, body: { name: "Strong methodology" } });
  assert.equal(tag.status, 201);
  const view = await call(reviews, "Get", { user: dr, params: { id: "d1" } });
  assert.equal(view.body.canReview, true);
  assert.deepEqual(view.body.myTags.map((t) => t.name), ["Strong methodology"]);
  assert.equal((await call(reviews, "Post", { user: dr, params: { id: "d1" }, body: { verdict: "changes" } })).status, 400, "feedback needed when asking for changes");
  const posted = await call(reviews, "Post", { user: dr, params: { id: "d1" }, body: { verdict: "changes", tags: [tag.body.tag.id, "not-mine"], body: "Tighten the research questions." } });
  assert.equal(posted.status, 201);
  assert.deepEqual(posted.body.review.tags.map((t) => t.name), ["Strong methodology"]);
  const forAma = await call(reviews, "Get", { params: { id: "d1" } });
  assert.equal(forAma.body.canReview, false);
  assert.equal(forAma.body.reviews[0].reviewer.name, "Dr. Mensah");
  await call(review, "Patch", { params: { id: posted.body.review.id }, body: { resolved: true } });
  const listed = await call(projectReviews, "Get", { params: { id: "p1" } });
  assert.ok(listed.body.reviews[0].resolvedAt);
  assert.equal((await call(review, "Delete", { params: { id: posted.body.review.id } })).status, 403, "only the reviewer deletes");
});

test("notes: anyone on the project adds them; they stay out of the documents list", async () => {
  const { call } = setup();
  const n = await call(notes, "Post", { user: kofi, params: { id: "p1" }, body: { kind: "board", title: "Architecture sketch" } });
  assert.equal(n.status, 201);
  assert.equal(n.body.note.kind, "board");
  const list = await call(notes, "Get", { params: { id: "p1" } });
  assert.deepEqual(list.body.notes.map((x) => [x.title, x.kind, x.mine]), [["Architecture sketch", "board", false]]);
  const docs = await call(documents, "Get");
  assert.ok(!docs.body.documents.some((d) => d.title === "Architecture sketch"));
  assert.equal((await call(note, "Patch", { params: { id: n.body.note.id }, body: { title: "System sketch" } })).status, 200);
  assert.equal((await call(note, "Delete", { user: kofi, params: { id: n.body.note.id } })).status, 200, "the author deletes");
  assert.equal((await call(notes, "Get", { user: { id: "zz", name: "Out", email: "out@x.com" }, params: { id: "p1" } })).status, 404);
});

test("agents only see and use tools for features the person has", async () => {
  const { env, run } = setup();
  run("INSERT INTO user_features (user_id, feature, enabled, created_at) VALUES ('u1', 'tasks', 0, 0)");
  clearFeatureCache();
  const ctx = { env, user: ama };
  const list = await handleMessage(ctx, { jsonrpc: "2.0", id: 1, method: "tools/list" });
  const names = list.result.tools.map((t) => t.name);
  assert.ok(!names.includes("create_task") && names.includes("create_document"));
  const r = await handleMessage({ env, user: ama }, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "list_tasks", arguments: { project_id: "p1" } } });
  assert.equal(r.result.isError, true);
  assert.match(r.result.content[0].text, /Tasks isn't available/);
});
