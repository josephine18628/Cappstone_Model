import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { workflowRuns, workflowRun, rerunRun, dispatchWorkflow, commitChecks, listIssues, createIssue, updateIssue, getPull, mergePull, createBranch, securityAlerts, addCollaborator, updateRepo } from "../lib/github-work.js";
import { toolList, TOOL_FEATURE } from "../lib/mcp/server.js";

// A small fake GitHub: routes are "METHOD /path" → (body, url) → [status, json]
let routes, calls, realFetch;
const json = (status, body) => new Response(body === undefined ? null : typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "Content-Type": typeof body === "string" ? "text/plain" : "application/json" } });
beforeEach(() => {
  routes = {};
  calls = [];
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    const key = `${(init.method || "GET").toUpperCase()} ${u.pathname}`;
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ key, body, search: u.search });
    const h = routes[key];
    if (!h) return json(404, { message: "Not Found" });
    const [status, out] = await h(body, u);
    return json(status, out);
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const R = "/repos/ama/twi-tutor";

test("CI: runs, a failed run with its failing step and the end of its log, re-runs and manual starts", async () => {
  routes[`GET ${R}/actions/runs`] = () => [200, { total_count: 1, workflow_runs: [{ id: 7, name: "CI", display_title: "Fix login", workflow_id: 3, run_number: 12, run_attempt: 1, event: "push", head_branch: "main", head_sha: "abcdef1234", status: "completed", conclusion: "failure", actor: { login: "ama" }, html_url: "https://github.com/x", created_at: "2026-12-14T10:00:00Z" }] }];
  const runs = await workflowRuns("t", "ama/twi-tutor", { branch: "main" });
  assert.equal(runs.runs[0].conclusion, "failure");
  assert.equal(runs.runs[0].sha, "abcdef1");
  assert.match(calls[0].search, /branch=main/);

  routes[`GET ${R}/actions/runs/7`] = () => [200, { id: 7, name: "CI", status: "completed", conclusion: "failure", head_sha: "abc", run_number: 12 }];
  routes[`GET ${R}/actions/runs/7/jobs`] = () => [200, { jobs: [{ id: 70, name: "test", status: "completed", conclusion: "failure", steps: [{ number: 1, name: "Install", conclusion: "success", status: "completed" }, { number: 2, name: "Run tests", conclusion: "failure", status: "completed" }] }, { id: 71, name: "lint", status: "completed", conclusion: "success", steps: [] }] }];
  routes[`GET ${R}/actions/jobs/70/logs`] = () => [200, "2026-12-14T10:00:01.0000000Z npm test\n2026-12-14T10:00:02.0000000Z \x1b[31mFAIL login.test.js\x1b[0m\n2026-12-14T10:00:03.0000000Z Expected 200, got 500"];
  const run = await workflowRun("t", "ama/twi-tutor", 7);
  const failed = run.jobs.find((j) => j.name === "test");
  assert.equal(failed.failedStep, "Run tests");
  assert.equal(failed.logTail, "npm test\nFAIL login.test.js\nExpected 200, got 500", "timestamps and colour codes removed");
  assert.equal(run.jobs.find((j) => j.name === "lint").logTail, undefined, "only failed jobs' logs are fetched");

  routes[`POST ${R}/actions/runs/7/rerun-failed-jobs`] = () => [201, {}];
  assert.deepEqual(await rerunRun("t", "ama/twi-tutor", 7), { ok: true });
  routes[`POST ${R}/actions/workflows/deploy.yml/dispatches`] = (b) => [204, undefined];
  await dispatchWorkflow("t", "ama/twi-tutor", "deploy.yml", { ref: "main", inputs: { target: "staging" } });
  assert.deepEqual(calls.at(-1).body, { ref: "main", inputs: { target: "staging" } });
});

test("a missing app permission is explained, naming the permission", async () => {
  routes[`POST ${R}/actions/runs/7/cancel`] = () => [403, { message: "Resource not accessible by integration" }];
  const { cancelRun } = await import("../lib/github-work.js");
  await assert.rejects(cancelRun("t", "ama/twi-tutor", 7), (e) => e.status === 403 && /needs the “Actions \(write\)” permission/.test(e.message) && e.code === "permission");
});

test("checks: check runs and commit statuses add up to passing, failing or pending", async () => {
  routes[`GET ${R}/commits/main/check-runs`] = () => [200, { check_runs: [{ name: "test", status: "completed", conclusion: "success" }, { name: "build", status: "in_progress", conclusion: null }] }];
  routes[`GET ${R}/commits/main/status`] = () => [200, { state: "success", statuses: [{ context: "vercel", state: "success" }] }];
  const c = await commitChecks("t", "ama/twi-tutor", "main");
  assert.deepEqual([c.overall, c.pending, c.failing], ["pending", 1, 0]);
  routes[`GET ${R}/commits/main/status`] = () => [200, { state: "failure", statuses: [{ context: "vercel", state: "failure" }] }];
  assert.equal((await commitChecks("t", "ama/twi-tutor", "main")).overall, "failing");
});

test("issues: pull requests are left out of issue lists; open, close and label", async () => {
  routes[`GET ${R}/issues`] = () => [200, [{ number: 1, title: "Bug", state: "open", user: { login: "kofi" }, labels: [{ name: "bug" }], assignees: [], comments: 2 }, { number: 2, title: "A PR", state: "open", pull_request: {}, labels: [], assignees: [] }]];
  const list = await listIssues("t", "ama/twi-tutor");
  assert.deepEqual(list.map((i) => [i.number, i.labels]), [[1, ["bug"]]]);
  routes[`POST ${R}/issues`] = (b) => [201, { number: 3, title: b.title, state: "open", labels: (b.labels || []).map((name) => ({ name })), assignees: [] }];
  assert.equal((await createIssue("t", "ama/twi-tutor", { title: "Add Ewe", labels: ["feature"] })).number, 3);
  routes[`PATCH ${R}/issues/3`] = (b) => [200, { number: 3, title: "Add Ewe", state: b.state, state_reason: b.state_reason, labels: [], assignees: [] }];
  const closed = await updateIssue("t", "ama/twi-tutor", 3, { state: "closed", state_reason: "completed" });
  assert.deepEqual([closed.state, closed.stateReason], ["closed", "completed"]);
  assert.deepEqual(calls.at(-1).body, { state: "closed", state_reason: "completed" }, "only what changed is sent");
});

test("pull requests: files with diffs (within a budget), reviews, checks, and merging", async () => {
  routes[`GET ${R}/pulls/5`] = () => [200, { number: 5, title: "Login", state: "open", user: { login: "kofi" }, head: { ref: "feature/login", sha: "fff0001" }, base: { ref: "main" }, mergeable: true, additions: 40, deletions: 2, commits: 3, body: "Adds login" }];
  routes[`GET ${R}/pulls/5/files`] = () => [200, [{ filename: "src/login.js", status: "added", additions: 40, deletions: 0, patch: "@@ -0,0 +1 @@\n+export const x = 1;" }]];
  routes[`GET ${R}/pulls/5/reviews`] = () => [200, [{ user: { login: "ama" }, state: "APPROVED", body: "" }]];
  routes[`GET ${R}/commits/fff0001/check-runs`] = () => [200, { check_runs: [{ name: "test", status: "completed", conclusion: "success" }] }];
  routes[`GET ${R}/commits/fff0001/status`] = () => [200, { statuses: [] }];
  const pr = await getPull("t", "ama/twi-tutor", 5);
  assert.equal(pr.files[0].patch, "@@ -0,0 +1 @@\n+export const x = 1;");
  assert.deepEqual([pr.reviews[0].state, pr.checks.overall, pr.head, pr.base], ["APPROVED", "passing", "feature/login", "main"]);
  routes[`PUT ${R}/pulls/5/merge`] = (b) => [200, { merged: true, sha: "123456789", message: "Pull Request successfully merged" }];
  assert.deepEqual(await mergePull("t", "ama/twi-tutor", 5, { method: "squash" }), { merged: true, sha: "1234567", message: "Pull Request successfully merged" });
  assert.equal(calls.at(-1).body.merge_method, "squash");
});

test("branches are created from another branch, with safe names only", async () => {
  routes[`GET ${R}/git/ref/heads/main`] = () => [200, { object: { sha: "a1b2c3d4e5" } }];
  routes[`POST ${R}/git/refs`] = (b) => [201, { ref: b.ref }];
  assert.deepEqual(await createBranch("t", "ama/twi-tutor", { name: "feature/login", from: "main" }), { branch: "feature/login", from: "main", sha: "a1b2c3d" });
  assert.deepEqual(calls.at(-1).body, { ref: "refs/heads/feature/login", sha: "a1b2c3d4e5" });
  await assert.rejects(createBranch("t", "ama/twi-tutor", { name: "../evil", from: "main" }), /branch name/);
  await assert.rejects(createBranch("t", "ama/twi-tutor", { name: "a b", from: "main" }), /branch name/);
});

test("security alerts: each kind on its own, never the secret itself, and kinds that are switched off say so", async () => {
  routes[`GET ${R}/dependabot/alerts`] = () => [200, [{ number: 1, dependency: { package: { name: "lodash", ecosystem: "npm" } }, security_advisory: { severity: "high", summary: "Prototype pollution" }, security_vulnerability: { first_patched_version: { identifier: "4.17.21" } } }]];
  routes[`GET ${R}/secret-scanning/alerts`] = () => [200, [{ number: 2, secret_type_display_name: "GitHub Personal Access Token", secret: "ghp_SECRET", created_at: "2026-12-01T00:00:00Z" }]];
  const s = await securityAlerts("t", "ama/twi-tutor");
  assert.deepEqual(s.dependabot[0], { number: 1, package: "lodash", ecosystem: "npm", severity: "high", summary: "Prototype pollution", fixedIn: "4.17.21", url: undefined });
  assert.equal(s.secretScanning[0].type, "GitHub Personal Access Token");
  assert.ok(!JSON.stringify(s).includes("ghp_SECRET"));
  assert.match(s.codeScanning.unavailable, /Code scanning alerts aren't switched on for this repository/);
  routes[`GET ${R}/dependabot/alerts`] = () => [403, { message: "Dependabot alerts are disabled for this repository." }];
  const off = await securityAlerts("t", "ama/twi-tutor");
  assert.match(off.dependabot.unavailable, /aren't switched on.*GitHub says: “Dependabot alerts are disabled for this repository\.”/);
});

test("administration: repository details, topics and inviting a collaborator", async () => {
  routes[`PATCH ${R}`] = (b) => [200, { description: b.description, homepage: b.homepage }];
  routes[`PUT ${R}/topics`] = (b) => [200, { names: b.names }];
  const out = await updateRepo("t", "ama/twi-tutor", { description: "Twi tutor", homepage: "https://twi.example", topics: ["Capstone Project", "ASR!"] });
  assert.deepEqual(out, { description: "Twi tutor", homepage: "https://twi.example", topics: ["capstone-project", "asr"] });
  await assert.rejects(updateRepo("t", "ama/twi-tutor", { homepage: "javascript:alert(1)" }), /http/);
  routes[`GET /users/kofi-gh`] = () => [200, { login: "kofi-gh" }];
  routes[`PUT ${R}/collaborators/kofi-gh`] = (b) => [201, { id: 9, permissions: b.permission }];
  assert.deepEqual(await addCollaborator("t", "ama/twi-tutor", "kofi-gh"), { invited: true, alreadyCollaborator: false, username: "kofi-gh" });
  assert.equal(calls.at(-1).body.permission, "push");
  await assert.rejects(addCollaborator("t", "ama/twi-tutor", "not a name"), /GitHub username/);
});

test("agents get the GitHub tools, under the GitHub feature switch, with read-only hints", () => {
  const names = toolList().map((t) => t.name);
  for (const n of ["repo_ci_runs", "repo_ci_run", "repo_ci_action", "repo_checks", "repo_deployments", "repo_issues", "create_repo_issue", "update_repo_issue", "comment_on_repo_issue", "repo_pull_requests", "create_pull_request", "review_pull_request", "merge_pull_request", "create_repo_branch", "repo_security_alerts", "repo_collaborators", "manage_repo"]) {
    assert.ok(names.includes(n), n);
    assert.equal(TOOL_FEATURE[n], "github", n);
  }
  assert.equal(toolList().find((t) => t.name === "repo_ci_run").annotations.readOnlyHint, true);
  assert.notEqual(toolList().find((t) => t.name === "merge_pull_request").annotations.readOnlyHint, true);
  assert.ok(!toolList({ github: false }).some((t) => t.name === "repo_ci_runs"), "switched off with the feature");
});

test("changing a workflow file without the Workflows permission says exactly that", async () => {
  const { gh } = await import("../lib/github-app.js");
  routes[`PATCH ${R}/git/refs/heads/main`] = () => [404, { message: "refusing to allow a GitHub App to create or update workflow `.github/workflows/ci.yml` without `workflows` permission" }];
  await assert.rejects(gh("t", "PATCH", `${R}/git/refs/heads/main`, { sha: "x" }), /“Workflows” permission/);
  routes[`PATCH ${R}/git/refs/heads/main`] = () => [403, { message: "Resource not accessible by integration" }];
  await assert.rejects(gh("t", "PATCH", `${R}/git/refs/heads/main`, { sha: "x" }), /isn't allowed to do this/);
});

test("a moment of GitHub trouble (503) is retried for reads, never for changes", async () => {
  const { gh } = await import("../lib/github-app.js");
  let n = 0;
  routes[`GET ${R}/issues/2`] = () => (++n < 3 ? [503, { message: "No server is currently available to service your request." }] : [200, { number: 2 }]);
  assert.deepEqual(await gh("t", "GET", `${R}/issues/2`), { number: 2 });
  assert.equal(n, 3);
  let m = 0;
  routes[`POST ${R}/issues`] = () => { m++; return [503, { message: "No server is currently available to service your request." }]; };
  await assert.rejects(gh("t", "POST", `${R}/issues`, { title: "x" }), /GitHub is having trouble right now/);
  assert.equal(m, 1, "a change is sent once");
});

test("GitHub's reasons come through: approving your own pull request, missing runs and workflows, workflow files", async () => {
  const { reviewPull, rerunRun, dispatchWorkflow } = await import("../lib/github-work.js");
  routes[`POST ${R}/pulls/1/reviews`] = () => [422, { message: "Unprocessable Entity", errors: ["Review Can not approve your own pull request"] }];
  await assert.rejects(reviewPull("t", "ama/twi-tutor", 1, { event: "APPROVE" }), /doesn't let you approve your own pull request/);
  await assert.rejects(rerunRun("t", "ama/twi-tutor", 99), /no workflow run 99/);
  await assert.rejects(dispatchWorkflow("t", "ama/twi-tutor", "ci.yml", { ref: "main" }), /no workflow “ci\.yml”/);
  const { commitFiles } = await import("../lib/github-app.js");
  routes[`GET ${R}`] = () => [200, { default_branch: "main", full_name: "ama/twi-tutor", html_url: "x", private: true }];
  routes[`GET ${R}/git/ref/heads/main`] = () => [200, { object: { sha: "h1" } }];
  routes[`GET ${R}/git/commits/h1`] = () => [200, { tree: { sha: "t1" } }];
  routes[`POST ${R}/git/trees`] = () => [403, { message: "Resource not accessible by integration" }];
  await assert.rejects(commitFiles("t", "ama/twi-tutor", { files: [{ path: ".github/workflows/ci.yml", content: "x" }], message: "CI" }), /“Workflows” permission/);
});

test("a pull request's conversation comes with it", async () => {
  routes[`GET ${R}/pulls/4`] = () => [200, { number: 4, title: "X", state: "open", head: { ref: "a", sha: "s1" }, base: { ref: "main" } }];
  routes[`GET ${R}/pulls/4/files`] = () => [200, []];
  routes[`GET ${R}/pulls/4/reviews`] = () => [200, []];
  routes[`GET ${R}/issues/4/comments`] = () => [200, [{ id: 1, user: { login: "kofi" }, body: "Looks good" }]];
  const pr = await getPull("t", "ama/twi-tutor", 4);
  assert.deepEqual(pr.commentsList.map((c) => [c.author, c.body]), [["kofi", "Looks good"]]);
});

test("repository settings: details, pending invitations, cancelling one, and a username that doesn't exist", async () => {
  const { repoDetails, invitations, cancelInvitation } = await import("../lib/github-work.js");
  routes[`GET ${R}`] = () => [200, { full_name: "ama/twi-tutor", description: null, homepage: "", topics: ["capstone"], private: true, default_branch: "main", html_url: "u", open_issues_count: 2 }];
  assert.deepEqual(await repoDetails("t", "ama/twi-tutor"), { fullName: "ama/twi-tutor", description: "", homepage: "", topics: ["capstone"], private: true, defaultBranch: "main", url: "u", openIssues: 2 });
  routes[`GET ${R}/invitations`] = () => [200, [{ id: 5, invitee: { login: "kofi-gh" }, permissions: "write", created_at: "2026-12-14T00:00:00Z" }]];
  assert.deepEqual((await invitations("t", "ama/twi-tutor")).map((i) => [i.id, i.login, i.permission]), [[5, "kofi-gh", "write"]]);
  routes[`DELETE ${R}/invitations/5`] = () => [204, undefined];
  assert.deepEqual(await cancelInvitation("t", "ama/twi-tutor", 5), { ok: true });
  await assert.rejects(cancelInvitation("t", "ama/twi-tutor", 6), /already accepted or cancelled/);
  await assert.rejects(addCollaborator("t", "ama/twi-tutor", "nobody-here-123"), /no GitHub account called “nobody-here-123”/);
  assert.ok(!calls.some((c) => c.key === `PUT ${R}/collaborators/nobody-here-123`), "no invitation is attempted for an unknown account");
  routes[`GET /users/ama`] = () => [200, { login: "ama" }];
  routes[`PUT ${R}/collaborators/ama`] = () => [422, { message: "Repository owner cannot be a collaborator" }];
  await assert.rejects(addCollaborator("t", "ama/twi-tutor", "ama"), /owns this repository, so they already have full access/);
});
