// Working on a project's repository beyond its files: CI (GitHub Actions), checks and commit statuses,
// deployments, issues, pull requests, security alerts, collaborators and repository details. Each call acts as
// the person (their GitHub user token), so GitHub applies both their access and the Kowari app's permissions:
//   read: checks, commit statuses, deployments, metadata, secret scanning alerts
//   read and write: actions, administration, code, codespaces, Dependabot alerts, issues, pull requests,
//                   security events (code scanning)
// Nothing here deletes a repository or its history.
import { gh, GitHubAppError, safeRepoPath } from "./github-app.js";

const API = "https://api.github.com";
const enc = encodeURIComponent;
const repoPath = (fullName) => `/repos/${fullName.split("/").map(enc).join("/")}`;
const clip = (s, n) => { const t = String(s ?? ""); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const when = (s) => (s ? new Date(s).getTime() : null);
const login = (u) => (u ? u.login : null);

// GitHub's "Resource not accessible by integration" means the app lacks a permission: say which one
async function call(token, method, path, body, permission, notFound) {
  try {
    return await gh(token, method, path, body);
  } catch (err) {
    // A run, workflow, issue or pull request that doesn't exist (the repository itself is fine)
    if (notFound && err instanceof GitHubAppError && err.status === 404) throw new GitHubAppError(404, notFound, "not_found");
    if (err instanceof GitHubAppError && err.status === 403 && /not accessible by integration/i.test(err.github || "")) {
      throw new GitHubAppError(403, `The Kowari GitHub app isn't allowed to do this${permission ? ` (it needs the “${permission}” permission)` : ""}. The person who manages the app can add it under the app's Permissions, then accept the change on GitHub.`, "permission");
    }
    // Security features answer 403/404 when they're switched off for a repository ("Dependabot alerts are disabled
    // for this repository.", "Advanced Security must be enabled…"): say that, in GitHub's words when it gives them
    if (err instanceof GitHubAppError && (err.status === 404 || err.status === 403) && permission && /alert|scanning/i.test(permission)) {
      const said = err.github && !/^Not Found$|^GitHub answered/i.test(err.github) ? ` GitHub says: “${err.github.replace(/\.$/, "")}.”` : "";
      throw new GitHubAppError(err.status, `${permission} aren't switched on for this repository. Turn them on in the repository's Settings → Code security on GitHub.${said}`, "unavailable");
    }
    throw err;
  }
}

// ---------- CI: GitHub Actions ----------
const runShape = (r) => ({
  id: r.id, name: r.name || r.display_title, title: r.display_title, workflowId: r.workflow_id, number: r.run_number, attempt: r.run_attempt,
  event: r.event, branch: r.head_branch, sha: (r.head_sha || "").slice(0, 7), status: r.status, conclusion: r.conclusion,
  actor: login(r.triggering_actor || r.actor), url: r.html_url, createdAt: when(r.created_at), updatedAt: when(r.updated_at),
});
export async function workflows(token, fullName) {
  const data = await call(token, "GET", `${repoPath(fullName)}/actions/workflows?per_page=100`, null, "Actions");
  return (data.workflows || []).map((w) => ({ id: w.id, name: w.name, path: w.path, state: w.state, url: w.html_url }));
}
export async function workflowRuns(token, fullName, { branch, status, workflow, limit = 15 } = {}) {
  const q = new URLSearchParams({ per_page: String(Math.min(50, Math.max(1, limit))) });
  if (branch) q.set("branch", branch);
  if (status) q.set("status", status);
  const base = workflow ? `${repoPath(fullName)}/actions/workflows/${enc(workflow)}/runs` : `${repoPath(fullName)}/actions/runs`;
  const data = await call(token, "GET", `${base}?${q}`, null, "Actions");
  return { total: data.total_count || 0, runs: (data.workflow_runs || []).map(runShape) };
}
// A run with its jobs and steps; with logs, the end of each failed job's log (where the error usually is)
export async function workflowRun(token, fullName, runId, { logs = true, logLines = 120 } = {}) {
  const base = `${repoPath(fullName)}/actions/runs/${enc(runId)}`;
  const missing = `There's no workflow run ${runId} in this repository.`;
  const [run, jobs] = await Promise.all([call(token, "GET", base, null, "Actions", missing), call(token, "GET", `${base}/jobs?per_page=100`, null, "Actions", missing)]);
  const shaped = (jobs.jobs || []).map((j) => ({
    id: j.id, name: j.name, status: j.status, conclusion: j.conclusion, url: j.html_url, startedAt: when(j.started_at), completedAt: when(j.completed_at),
    steps: (j.steps || []).map((s) => ({ number: s.number, name: s.name, status: s.status, conclusion: s.conclusion })),
  }));
  if (logs) {
    for (const job of shaped.filter((j) => j.conclusion === "failure").slice(0, 3)) {
      job.failedStep = (job.steps.find((s) => s.conclusion === "failure") || {}).name || null;
      job.logTail = await jobLogTail(token, fullName, job.id, logLines).catch(() => null);
    }
  }
  return { ...runShape(run), jobs: shaped };
}
// The last lines of a job's log, without GitHub's timestamps and colour codes
export async function jobLogTail(token, fullName, jobId, lines = 120) {
  const res = await fetch(`${API}${repoPath(fullName)}/actions/jobs/${enc(jobId)}/logs`, {
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "User-Agent": "Kowari/1.0", "X-GitHub-Api-Version": "2022-11-28" },
    redirect: "follow", signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) return null;
  const text = await res.text();
  const all = text.split("\n").map((l) => l.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z\s?/, "").replace(/\x1b\[[0-9;]*m/g, ""));
  return all.slice(-Math.min(400, Math.max(10, lines))).join("\n").slice(-24000);
}
export async function rerunRun(token, fullName, runId, { failedOnly = true } = {}) {
  await call(token, "POST", `${repoPath(fullName)}/actions/runs/${enc(runId)}/${failedOnly ? "rerun-failed-jobs" : "rerun"}`, {}, "Actions (write)", `There's no workflow run ${runId} in this repository.`);
  return { ok: true };
}
export async function cancelRun(token, fullName, runId) {
  await call(token, "POST", `${repoPath(fullName)}/actions/runs/${enc(runId)}/cancel`, {}, "Actions (write)", `There's no workflow run ${runId} in this repository.`);
  return { ok: true };
}
// Start a workflow that has a workflow_dispatch trigger
export async function dispatchWorkflow(token, fullName, workflow, { ref, inputs } = {}) {
  await call(token, "POST", `${repoPath(fullName)}/actions/workflows/${enc(workflow)}/dispatches`, { ref, ...(inputs && Object.keys(inputs).length ? { inputs } : {}) }, "Actions (write)", `There's no workflow “${workflow}” in this repository (workflows live in .github/workflows).`);
  return { ok: true };
}

// ---------- checks, statuses and deployments ----------
// Everything that ran against a commit or branch: check runs (Actions and apps) and commit statuses, summed up
export async function commitChecks(token, fullName, ref) {
  const r = `${repoPath(fullName)}/commits/${enc(ref)}`;
  const [checks, status] = await Promise.all([
    call(token, "GET", `${r}/check-runs?per_page=100`, null, "Checks").catch((e) => (e.code === "permission" ? { check_runs: [], missing: true } : Promise.reject(e))),
    call(token, "GET", `${r}/status`, null, "Commit statuses").catch((e) => (e.code === "permission" ? { statuses: [], state: null } : Promise.reject(e))),
  ]);
  const runs = (checks.check_runs || []).map((c) => ({ name: c.name, status: c.status, conclusion: c.conclusion, url: c.html_url, app: c.app && c.app.name }));
  const statuses = (status.statuses || []).map((s) => ({ name: s.context, state: s.state, description: s.description, url: s.target_url }));
  const failing = runs.filter((c) => ["failure", "timed_out", "cancelled", "action_required"].includes(c.conclusion)).length + statuses.filter((s) => s.state === "failure" || s.state === "error").length;
  const pending = runs.filter((c) => c.status !== "completed").length + statuses.filter((s) => s.state === "pending").length;
  return { ref, overall: failing ? "failing" : pending ? "pending" : runs.length || statuses.length ? "passing" : "none", failing, pending, checks: runs, statuses };
}
export async function deployments(token, fullName, { environment, limit = 10 } = {}) {
  const q = new URLSearchParams({ per_page: String(Math.min(30, limit)) });
  if (environment) q.set("environment", environment);
  const list = await call(token, "GET", `${repoPath(fullName)}/deployments?${q}`, null, "Deployments");
  return Promise.all(list.map(async (d) => {
    const st = await call(token, "GET", `${repoPath(fullName)}/deployments/${d.id}/statuses?per_page=1`, null, "Deployments").catch(() => []);
    const s = st[0] || {};
    return { id: d.id, environment: d.environment, ref: d.ref, sha: (d.sha || "").slice(0, 7), creator: login(d.creator), createdAt: when(d.created_at), state: s.state || null, url: s.environment_url || s.target_url || null };
  }));
}

// ---------- issues ----------
const issueShape = (i) => ({
  number: i.number, title: i.title, state: i.state, stateReason: i.state_reason || null, author: login(i.user), assignees: (i.assignees || []).map(login),
  labels: (i.labels || []).map((l) => (typeof l === "string" ? l : l.name)), comments: i.comments, url: i.html_url, createdAt: when(i.created_at), updatedAt: when(i.updated_at),
  isPullRequest: Boolean(i.pull_request),
});
export async function listIssues(token, fullName, { state = "open", labels, assignee, limit = 20 } = {}) {
  const q = new URLSearchParams({ state, per_page: String(Math.min(50, limit + 10)), sort: "updated" });
  if (labels) q.set("labels", Array.isArray(labels) ? labels.join(",") : labels);
  if (assignee) q.set("assignee", assignee);
  const data = await call(token, "GET", `${repoPath(fullName)}/issues?${q}`, null, "Issues");
  // GitHub lists pull requests as issues too; they have their own tools
  return data.filter((i) => !i.pull_request).slice(0, limit).map(issueShape);
}
export async function getIssue(token, fullName, number) {
  const [issue, comments] = await Promise.all([
    call(token, "GET", `${repoPath(fullName)}/issues/${enc(number)}`, null, "Issues", `There's no issue #${number} in this repository.`),
    call(token, "GET", `${repoPath(fullName)}/issues/${enc(number)}/comments?per_page=50`, null, "Issues", `There's no issue #${number} in this repository.`),
  ]);
  return { ...issueShape(issue), body: clip(issue.body, 12000), commentsList: comments.map((c) => ({ id: c.id, author: login(c.user), body: clip(c.body, 4000), createdAt: when(c.created_at), url: c.html_url })) };
}
export async function createIssue(token, fullName, { title, body, labels, assignees }) {
  const i = await call(token, "POST", `${repoPath(fullName)}/issues`, { title: clip(title, 250), body: body ? clip(body, 60000) : undefined, labels, assignees }, "Issues (write)");
  return issueShape(i);
}
export async function updateIssue(token, fullName, number, patch) {
  const body = {};
  for (const k of ["title", "body", "state", "state_reason", "labels", "assignees"]) if (patch[k] !== undefined) body[k] = patch[k];
  const i = await call(token, "PATCH", `${repoPath(fullName)}/issues/${enc(number)}`, body, "Issues (write)");
  return issueShape(i);
}
// Comments on issues and pull requests alike (a pull request's conversation is its issue's)
export async function commentOn(token, fullName, number, body) {
  const c = await call(token, "POST", `${repoPath(fullName)}/issues/${enc(number)}/comments`, { body: clip(body, 60000) }, "Issues or Pull requests (write)");
  return { id: c.id, url: c.html_url };
}

// ---------- pull requests ----------
const prShape = (p) => ({
  number: p.number, title: p.title, state: p.merged_at ? "merged" : p.state, draft: Boolean(p.draft), author: login(p.user),
  head: p.head && p.head.ref, base: p.base && p.base.ref, sha: p.head && (p.head.sha || "").slice(0, 7), url: p.html_url,
  createdAt: when(p.created_at), updatedAt: when(p.updated_at), mergedAt: when(p.merged_at),
});
export async function listPulls(token, fullName, { state = "open", limit = 20 } = {}) {
  const data = await call(token, "GET", `${repoPath(fullName)}/pulls?state=${enc(state)}&per_page=${Math.min(50, limit)}&sort=updated&direction=desc`, null, "Pull requests");
  return data.map(prShape);
}
export async function getPull(token, fullName, number, { patches = true } = {}) {
  const base = `${repoPath(fullName)}/pulls/${enc(number)}`;
  const missing = `There's no pull request #${number} in this repository.`;
  // A pull request's conversation is its issue's comments
  const [pr, files, reviews, comments] = await Promise.all([
    call(token, "GET", base, null, "Pull requests", missing),
    call(token, "GET", `${base}/files?per_page=100`, null, "Pull requests", missing),
    call(token, "GET", `${base}/reviews?per_page=50`, null, "Pull requests", missing),
    call(token, "GET", `${repoPath(fullName)}/issues/${enc(number)}/comments?per_page=50`, null, "Pull requests", missing).catch(() => []),
  ]);
  const checks = await commitChecks(token, fullName, pr.head.sha).catch(() => null);
  let budget = 30000;
  return {
    ...prShape(pr), body: clip(pr.body, 8000), mergeable: pr.mergeable, mergeableState: pr.mergeable_state, additions: pr.additions, deletions: pr.deletions, commits: pr.commits,
    files: files.map((f) => {
      const patch = patches && f.patch && budget > 0 ? clip(f.patch, Math.min(6000, budget)) : undefined;
      if (patch) budget -= patch.length;
      return { path: f.filename, status: f.status, additions: f.additions, deletions: f.deletions, ...(patch ? { patch } : {}) };
    }),
    reviews: reviews.map((r) => ({ author: login(r.user), state: r.state, body: clip(r.body, 2000), at: when(r.submitted_at) })),
    commentsList: comments.map((c) => ({ id: c.id, author: login(c.user), body: clip(c.body, 4000), createdAt: when(c.created_at), url: c.html_url })),
    checks: checks && { overall: checks.overall, failing: checks.failing, pending: checks.pending },
  };
}
export async function createPull(token, fullName, { title, body, head, base, draft }) {
  const p = await call(token, "POST", `${repoPath(fullName)}/pulls`, { title: clip(title, 250), body: body ? clip(body, 60000) : undefined, head, base, draft: Boolean(draft) }, "Pull requests (write)");
  return prShape(p);
}
export async function mergePull(token, fullName, number, { method = "squash", title, message } = {}) {
  const out = await call(token, "PUT", `${repoPath(fullName)}/pulls/${enc(number)}/merge`, { merge_method: method, ...(title ? { commit_title: clip(title, 250) } : {}), ...(message ? { commit_message: clip(message, 4000) } : {}) }, "Pull requests (write) and Code (write)");
  return { merged: Boolean(out.merged), sha: (out.sha || "").slice(0, 7), message: out.message };
}
export async function reviewPull(token, fullName, number, { event, body }) {
  const r = await call(token, "POST", `${repoPath(fullName)}/pulls/${enc(number)}/reviews`, { event, ...(body ? { body: clip(body, 60000) } : {}) }, "Pull requests (write)");
  return { id: r.id, state: r.state, url: r.html_url };
}

// ---------- branches ----------
export async function createBranch(token, fullName, { name, from }) {
  const clean = String(name || "").trim();
  if (!/^[\w./-]{1,200}$/.test(clean) || clean.includes("..") || clean.startsWith("/") || clean.endsWith("/") || clean.endsWith(".lock")) throw new GitHubAppError(422, "Use a branch name like feature/login (letters, numbers, - _ . /).");
  const ref = await call(token, "GET", `${repoPath(fullName)}/git/ref/heads/${String(from).split("/").map(enc).join("/")}`, null, "Code");
  await call(token, "POST", `${repoPath(fullName)}/git/refs`, { ref: `refs/heads/${clean}`, sha: ref.object.sha }, "Code (write)");
  return { branch: clean, from, sha: ref.object.sha.slice(0, 7) };
}

// ---------- security ----------
// Open alerts from code scanning, Dependabot and secret scanning. Each kind may be switched off for a repository.
export async function securityAlerts(token, fullName, { limit = 20 } = {}) {
  const get = (path, label) => call(token, "GET", `${repoPath(fullName)}/${path}`, null, label).then((list) => ({ list }), (err) => ({ error: err.message }));
  const [code, deps, secrets] = await Promise.all([
    get(`code-scanning/alerts?state=open&per_page=${limit}`, "Code scanning alerts"),
    get(`dependabot/alerts?state=open&per_page=${limit}`, "Dependabot alerts"),
    get(`secret-scanning/alerts?state=open&per_page=${limit}`, "Secret scanning alerts"),
  ]);
  return {
    codeScanning: code.error ? { unavailable: code.error } : code.list.map((a) => ({ number: a.number, rule: a.rule && (a.rule.description || a.rule.id), severity: (a.rule && (a.rule.security_severity_level || a.rule.severity)) || null, tool: a.tool && a.tool.name, path: a.most_recent_instance && a.most_recent_instance.location && a.most_recent_instance.location.path, line: a.most_recent_instance && a.most_recent_instance.location && a.most_recent_instance.location.start_line, url: a.html_url })),
    dependabot: deps.error ? { unavailable: deps.error } : deps.list.map((a) => ({ number: a.number, package: a.dependency && a.dependency.package && a.dependency.package.name, ecosystem: a.dependency && a.dependency.package && a.dependency.package.ecosystem, severity: a.security_advisory && a.security_advisory.severity, summary: a.security_advisory && a.security_advisory.summary, fixedIn: a.security_vulnerability && a.security_vulnerability.first_patched_version && a.security_vulnerability.first_patched_version.identifier, url: a.html_url })),
    // Never the secret itself
    secretScanning: secrets.error ? { unavailable: secrets.error } : secrets.list.map((a) => ({ number: a.number, type: a.secret_type_display_name || a.secret_type, createdAt: when(a.created_at), url: a.html_url })),
  };
}

// ---------- repository details and collaborators (administration) ----------
export async function updateRepo(token, fullName, { description, homepage, topics }) {
  const patch = {};
  if (description !== undefined) patch.description = clip(description, 350);
  if (homepage !== undefined) {
    if (homepage && !/^https?:\/\//i.test(homepage)) throw new GitHubAppError(422, "The website must start with http:// or https://.");
    patch.homepage = homepage;
  }
  const out = {};
  if (Object.keys(patch).length) Object.assign(out, await call(token, "PATCH", repoPath(fullName), patch, "Administration (write)"));
  if (Array.isArray(topics)) {
    const clean = topics.map((t) => String(t).toLowerCase().trim().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50)).filter(Boolean).slice(0, 20);
    const t = await call(token, "PUT", `${repoPath(fullName)}/topics`, { names: clean }, "Administration (write)");
    out.topics = t.names;
  }
  return { description: out.description, homepage: out.homepage, topics: out.topics };
}
// The repository's details as its settings show them
export async function repoDetails(token, fullName) {
  const r = await call(token, "GET", repoPath(fullName), null, "Metadata");
  return { fullName: r.full_name, description: r.description || "", homepage: r.homepage || "", topics: r.topics || [], private: Boolean(r.private), defaultBranch: r.default_branch, url: r.html_url, openIssues: r.open_issues_count };
}
// Invitations sent but not yet accepted
export async function invitations(token, fullName) {
  const list = await call(token, "GET", `${repoPath(fullName)}/invitations?per_page=100`, null, "Administration");
  return list.map((i) => ({ id: i.id, login: login(i.invitee), permission: i.permissions, createdAt: when(i.created_at), url: i.html_url }));
}
export async function cancelInvitation(token, fullName, id) {
  await call(token, "DELETE", `${repoPath(fullName)}/invitations/${enc(id)}`, null, "Administration (write)", "That invitation was already accepted or cancelled.");
  return { ok: true };
}
export async function collaborators(token, fullName) {
  const list = await call(token, "GET", `${repoPath(fullName)}/collaborators?per_page=100`, null, "Administration");
  return list.map((u) => ({ login: u.login, role: u.role_name, url: u.html_url }));
}
export async function addCollaborator(token, fullName, username, permission = "push") {
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(String(username || ""))) throw new GitHubAppError(422, "That isn't a GitHub username.");
  // GitHub answers an invitation to an account that doesn't exist with a misleading permission error, so the
  // account is looked up first
  await call(token, "GET", `/users/${enc(username)}`, null, null, `There's no GitHub account called “${username}”. Check the spelling of their username.`);
  let out;
  try {
    out = await call(token, "PUT", `${repoPath(fullName)}/collaborators/${enc(username)}`, { permission: ["pull", "triage", "push", "maintain"].includes(permission) ? permission : "push" }, "Administration (write)", `There's no GitHub account called “${username}”.`);
  } catch (err) {
    if (/owner cannot be a collaborator/i.test(err.message)) throw new GitHubAppError(422, `${username} owns this repository, so they already have full access.`, "owner");
    throw err;
  }
  return { invited: Boolean(out && out.id), alreadyCollaborator: !out, username };
}

// A link that opens the repository in a GitHub Codespace (GitHub asks the person to confirm, and bills them)
export const codespaceUrl = (fullName, branch) => `https://codespaces.new/${fullName}${branch ? `?ref=${enc(branch)}` : ""}`;
export { safeRepoPath };
