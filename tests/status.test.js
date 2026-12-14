import { test } from "node:test";
import assert from "node:assert/strict";
import { createD1 } from "./helpers/d1.js";
import { runChecks, CHECKS } from "../lib/status.js";
import * as status from "../functions/api/admin/status.js";

function fakeFetch(routes) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    for (const [re, fn] of routes) if (re.test(u)) return fn(u, init);
    return new Response("not found", { status: 404 });
  };
  return () => { globalThis.fetch = real; };
}
const one = async (env, id, opts = {}) => (await runChecks(env, { origin: "https://k.test", only: [id], ...opts })).checks[0];

test("every check has an id, a group and a name; ids are unique", () => {
  const ids = CHECKS.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const c of CHECKS) assert.ok(c.id && c.group && c.name && typeof c.run === "function", c.id);
  assert.ok(ids.includes("github-token") && ids.includes("ai-deep") && ids.includes("datasets-imf-series") && ids.includes("latex"));
});

test("platform checks: database, storage, email, bot protection", async () => {
  const DB = createD1();
  assert.equal((await one({ DB }, "d1")).state, "ok");
  assert.equal((await one({}, "r2")).state, "fail");
  assert.equal((await one({ FILES: { list: async () => ({ objects: [{ key: "a" }] }) } }, "r2")).detail, "Reachable; files are stored");
  const mailer = (body, status = 200) => ({ fetch: async () => new Response(JSON.stringify(body), { status }) });
  assert.equal((await one({ MAILER: mailer({ ok: true, from: "kowari@visiostudioworks.com" }) }, "mailer")).state, "ok");
  assert.equal((await one({ MAILER: mailer({ ok: false }) }, "mailer")).state, "fail");
  assert.equal((await one({ MAILER: { fetch: async () => new Response("no", { status: 405 }) } }, "mailer")).state, "warn", "an older mailer without /health");
  assert.equal((await one({}, "mailer")).state, "fail");

  let restore = fakeFetch([[/siteverify/, () => Response.json({ success: false, "error-codes": ["invalid-input-response"] })]]);
  assert.equal((await one({ TURNSTILE_SECRET: "s" }, "turnstile")).state, "ok", "an invalid test token means the secret works");
  restore();
  restore = fakeFetch([[/siteverify/, () => Response.json({ success: false, "error-codes": ["invalid-input-secret"] })]]);
  assert.equal((await one({ TURNSTILE_SECRET: "bad" }, "turnstile")).state, "fail");
  restore();
});

test("GitHub token: missing, rejected, accepted with its limit", async () => {
  assert.equal((await one({}, "github-token")).state, "warn");
  let seen;
  let restore = fakeFetch([[/rate_limit/, (u, init) => { seen = init.headers.Authorization; return Response.json({ resources: { search: { limit: 30, remaining: 29 } } }); }]]);
  const accepted = await one({ GITHUB_TOKEN: "github_pat_x" }, "github-token");
  assert.equal(accepted.state, "ok");
  assert.match(accepted.detail, /29 of 30/);
  assert.equal(seen, "Bearer github_pat_x");
  restore();
  restore = fakeFetch([[/rate_limit/, () => new Response("{}", { status: 401 })]]);
  assert.match((await one({ GITHUB_TOKEN: "old" }, "github-token")).detail, /rejected/);
  restore();
});

test("AI checks ask each model for one word, recorded as 'status' usage against the admin", async () => {
  const DB = createD1();
  const asked = [];
  const AI = { run: async (model) => { asked.push(model); return { choices: [{ message: { content: "OK" } }], usage: { prompt_tokens: 9, completion_tokens: 1 } }; } };
  const report = await runChecks({ AI, DB }, { only: ["ai-fast", "ai-deep", "ai-fallback"], userId: "admin-1" });
  assert.deepEqual(report.summary, { ok: 3, warn: 0, fail: 0, off: 0 });
  assert.equal(asked.length, 3);
  const rows = DB.raw.prepare("SELECT purpose, user_id FROM ai_usage").all();
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => r.purpose === "status" && r.user_id === "admin-1"));
  assert.equal((await one({}, "ai-fast")).state, "fail", "no AI binding");
});

test("rate limits read as limited (with advice), hangs as failures, optional services as not set up", async () => {
  const restore = fakeFetch([[/semanticscholar/, () => new Response("{}", { status: 429 })]]);
  const s2 = await one({}, "papers-semanticscholar");
  assert.equal(s2.state, "warn");
  assert.match(s2.detail, /S2_API_KEY/);
  restore();
  assert.equal((await one({}, "papers-core")).state, "off");
  const slow = CHECKS.find((c) => c.id === "dicebear");
  const original = slow.run;
  slow.run = () => new Promise(() => {});
  const hung = await one({}, "dicebear", { timeoutMs: 50 });
  slow.run = original;
  assert.equal(hung.state, "fail");
  assert.equal(hung.detail, "Didn't answer in time");
});

test("the endpoint is for admins only", async () => {
  const env = { DB: createD1(), ADMIN_EMAILS: "admin@k.test" };
  const call = (user) => status.onRequestGet({ request: new Request("https://k.test/api/admin/status?only=d1"), env, data: { user } });
  assert.equal((await call({ id: "u", email: "someone@k.test" })).status, 404);
  const res = await call({ id: "a", email: "admin@k.test" });
  const body = await res.json();
  assert.equal(body.checks.length, 1);
  assert.equal(body.checks[0].id, "d1");
});
