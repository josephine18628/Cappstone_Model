import { test } from "node:test";
import assert from "node:assert/strict";
import { createD1 } from "./helpers/d1.js";
import { cleanBlocks, validateAnswers, summarize, toCsv, cleanAudience, audienceFits } from "../lib/forms.js";
import * as adminForms from "../functions/api/admin/forms/index.js";
import * as adminForm from "../functions/api/admin/forms/[id]/index.js";
import * as publish from "../functions/api/admin/forms/[id]/publish.js";
import * as results from "../functions/api/admin/forms/[id]/responses.js";
import * as myForms from "../functions/api/forms/index.js";
import * as answer from "../functions/api/forms/[id]/index.js";
import * as dismiss from "../functions/api/forms/[id]/dismiss.js";

const admin = { id: "a1", name: "Andrew", email: "admin@kowari.test" };
const ama = { id: "u1", name: "Ama Mensah", email: "ama@example.com" };
const kofi = { id: "u2", name: "Kofi Boateng", email: "kofi@example.com" };

const BLOCKS = [
  { id: "q1", type: "rating", label: "How useful is Kowari?", required: true, max: 5 },
  { id: "q2", type: "choice", label: "Favourite feature", options: [{ id: "o1", label: "Ideas" }, { id: "o2", label: "Documents" }], other: true },
  { id: "q3", type: "checkboxes", label: "What do you use?", options: [{ id: "c1", label: "Research" }, { id: "c2", label: "Diagrams" }] },
  { id: "p", type: "page" },
  { id: "q4", type: "long", label: "What should we improve?" },
  { id: "q5", type: "email", label: "Email (optional)" },
];

function setup() {
  const DB = createD1();
  const run = (sql, ...a) => DB.raw.prepare(sql).run(...a);
  for (const u of [admin, ama, kofi]) run("INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, 'x', 0)", u.id, u.name, u.email);
  run("INSERT INTO schools (id, name, name_key, country, source) VALUES (1, 'Ashesi University', 'ashesi university', 'Ghana', 'dataset'), (2, 'KNUST', 'knust', 'Ghana', 'dataset')");
  run("INSERT INTO user_profiles (user_id, role, school_id, updated_at) VALUES ('u1', 'student', 1, 0), ('u2', 'student', 2, 0)");
  const env = { DB, ADMIN_EMAILS: admin.email };
  const call = async (mod, method, { user = admin, path = "/x", body, params = {} } = {}) => {
    const res = await mod[`onRequest${method}`]({ request: new Request(`https://k.test${path}`, { method: method.toUpperCase(), body: body ? JSON.stringify(body) : undefined }), env, data: { user }, params });
    const type = res.headers.get("Content-Type") || "";
    return { status: res.status, body: type.includes("json") ? await res.json() : await res.text() };
  };
  return { DB, env, call };
}

test("cleanBlocks keeps valid blocks, fixes ids and options, and drops junk", () => {
  const out = cleanBlocks([
    { id: "a!", type: "short", label: "Name", required: 1 },
    { id: "same", type: "choice", label: "Pick", options: ["Yes", "Yes", "", { label: "No" }] },
    { id: "same", type: "scale", min: 7, max: 99 },
    { type: "script", label: "<x>" },
  ]);
  assert.equal(out.length, 3);
  assert.notEqual(out[0].id, "a!");
  assert.equal(out[0].required, true);
  assert.deepEqual(out[1].options.map((o) => o.label), ["Yes", "No"]);
  assert.notEqual(out[2].id, out[1].id, "duplicate ids are renamed");
  assert.deepEqual([out[2].min, out[2].max], [1, 5]);
});

test("answers are checked against the form", () => {
  assert.deepEqual(validateAnswers(BLOCKS, {}).errors, { q1: "This question needs an answer." });
  const bad = validateAnswers(BLOCKS, { q1: 9, q2: "zzz", q5: "not-an-email" });
  assert.deepEqual(Object.keys(bad.errors).sort(), ["q1", "q2", "q5"]);
  const good = validateAnswers(BLOCKS, { q1: 4, q2: { other: "Diagrams too" }, q3: ["c1", "nope", "c2"], q4: "  More templates  ", unknown: "x" });
  assert.deepEqual(good.answers, { q1: 4, q2: { other: "Diagrams too" }, q3: ["c1", "c2"], q4: "More templates" });
});

test("summaries and CSV", () => {
  const responses = [
    { name: "Ama", email: "a@x", school: "Ashesi", role: "student", createdAt: 0, answers: { q1: 5, q2: "o2", q3: ["c1"], q4: "=SUM(1)" } },
    { name: "Kofi", email: "k@x", createdAt: 0, answers: { q1: 3, q2: { other: "Team" }, q3: ["c1", "c2"] } },
  ];
  const s = summarize(BLOCKS, responses);
  assert.equal(s[0].average, 4);
  assert.deepEqual(s[0].distribution.map((d) => d.count), [0, 0, 1, 0, 1]);
  assert.deepEqual(s[1].options, [{ label: "Ideas", count: 0 }, { label: "Documents", count: 1 }, { label: "Other", count: 1 }]);
  assert.deepEqual(s[2].options.map((o) => o.count), [2, 1]);
  const csv = toCsv(BLOCKS, responses);
  assert.match(csv, /^Submitted,Name,Email,School,Role,How useful is Kowari\?/);
  assert.match(csv, /'=SUM\(1\)/, "formula injection is neutralised");
  assert.match(csv, /Other: Team/);
});

test("audiences: everyone, schools, roles", () => {
  const a = cleanAudience({ type: "schools", schoolIds: ["2", 2, "x"], roles: ["student", "hacker"] });
  assert.deepEqual(a, { type: "schools", schoolIds: [2], roles: ["student"] });
  assert.equal(audienceFits(a, { school_id: 2, role: "student" }), true);
  assert.equal(audienceFits(a, { school_id: 1, role: "student" }), false);
  assert.equal(audienceFits(cleanAudience({ type: "schools", schoolIds: [] }), null), true, "no schools chosen means everyone");
});

test("an admin builds a form, sends it to one school, and reads the answers", async () => {
  const { call, DB } = setup();
  assert.equal((await call(adminForms, "Post", { user: ama, body: {} })).status, 404, "admins only");
  const { body: created } = await call(adminForms, "Post", { body: { title: "How's Kowari?" } });
  const id = created.id;
  const saved = await call(adminForm, "Patch", { params: { id }, body: { blocks: BLOCKS, settings: { thankYou: "Medaase!" } } });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.reach, 3);

  // Drafts aren't visible to people
  assert.deepEqual((await call(myForms, "Get", { user: ama })).body.forms, []);
  assert.equal((await call(answer, "Get", { user: ama, params: { id } })).status, 404);

  const live = await call(publish, "Post", { params: { id }, body: { status: "live", audience: { type: "schools", schoolIds: [1] } } });
  assert.equal(live.status, 200);
  assert.deepEqual((await call(myForms, "Get", { user: ama })).body.forms.map((f) => f.title), ["How's Kowari?"]);
  assert.deepEqual((await call(myForms, "Get", { user: kofi })).body.forms, [], "Kofi's school wasn't chosen");
  assert.equal((await call(answer, "Get", { user: kofi, params: { id } })).status, 404);

  const missing = await call(answer, "Post", { user: ama, params: { id }, body: { answers: {} } });
  assert.equal(missing.status, 400);
  assert.ok(missing.body.errors.q1);
  const sent = await call(answer, "Post", { user: ama, params: { id }, body: { answers: { q1: 5, q2: "o1", q4: "Great" } } });
  assert.equal(sent.status, 201);
  assert.equal(sent.body.thankYou, "Medaase!");
  assert.equal((await call(answer, "Post", { user: ama, params: { id }, body: { answers: { q1: 4 } } })).status, 409, "one answer each");
  assert.deepEqual((await call(myForms, "Get", { user: ama })).body.forms, [], "answered forms leave the dashboard");

  const r = await call(results, "Get", { params: { id } });
  assert.equal(r.body.responses.length, 1);
  assert.equal(r.body.responses[0].school, "Ashesi University");
  assert.equal(r.body.summary[0].average, 5);
  const csv = await call(results, "Get", { path: "/x?format=csv", params: { id } });
  assert.match(csv.body, /Ama Mensah/);

  await call(publish, "Post", { params: { id }, body: { status: "closed" } });
  assert.equal((await call(answer, "Post", { user: ama, params: { id }, body: { answers: { q1: 4 } } })).status, 409);
  assert.equal(DB.raw.prepare("SELECT status FROM forms").get().status, "closed");
});

test("people can put a form off", async () => {
  const { call } = setup();
  const { body: created } = await call(adminForms, "Post", { body: {} });
  await call(publish, "Post", { params: { id: created.id }, body: { status: "live" } });
  assert.equal((await call(myForms, "Get", { user: kofi })).body.forms.length, 1);
  await call(dismiss, "Post", { user: kofi, params: { id: created.id } });
  assert.equal((await call(myForms, "Get", { user: kofi })).body.forms.length, 0);
  assert.equal((await call(answer, "Get", { user: kofi, params: { id: created.id } })).status, 200, "the link still works");
});

test("a form needs a question before it can go live", async () => {
  const { call } = setup();
  const { body: created } = await call(adminForms, "Post", { body: { blank: true } });
  const r = await call(publish, "Post", { params: { id: created.id }, body: { status: "live" } });
  assert.equal(r.status, 400);
});
