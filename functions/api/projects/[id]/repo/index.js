// A project's repository.
// GET: which repository, what I can do, and my GitHub connection.
// POST { action: "create", name?, private?, description? } creates one on my GitHub account with a README
//      from the project; { action: "link", fullName } links one the Kowari app can reach. Owner only.
// DELETE unlinks it (the repository stays on GitHub).
import { json, readJson } from "../../../../../lib/auth.js";
import { projectRepo, need, repoError } from "../../../../../lib/project-repo.js";
import { account, createRepo, repoInfo, repoName, readmeFor, appMissing, installUrl, validFullName, GitHubAppError } from "../../../../../lib/github-app.js";
import { logActivity } from "../../../../../lib/tasks.js";

export async function onRequestGet({ env, data, params }) {
  const ctx = await projectRepo(env, params.id, data.user);
  if (!ctx) return json({ error: "Project not found." }, 404);
  const acct = await account(env, data.user.id);
  return json({
    repo: ctx.repo,
    available: !appMissing(env).length,
    you: { connected: Boolean(ctx.token), login: acct ? acct.login : null, avatar: acct ? acct.avatar_url : null, canManage: ctx.canManage, canWrite: ctx.canWrite, canRead: Boolean(ctx.readToken), supervisor: ctx.supervisor },
    installUrl: installUrl(env),
    suggestedName: repoName(ctx.project.title),
  });
}

async function save(env, projectId, repo, userId, created) {
  await env.DB.prepare(
    `INSERT INTO project_repos (project_id, repo_id, full_name, html_url, default_branch, private, created_by_kowari, linked_by, linked_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(project_id) DO UPDATE SET repo_id = excluded.repo_id, full_name = excluded.full_name, html_url = excluded.html_url, default_branch = excluded.default_branch,
       private = excluded.private, created_by_kowari = excluded.created_by_kowari, linked_by = excluded.linked_by, linked_at = excluded.linked_at`,
  ).bind(projectId, repo.id, repo.fullName, repo.url, repo.defaultBranch, repo.private ? 1 : 0, created ? 1 : 0, userId, Date.now()).run();
}

export async function onRequestPost({ request, env, data, params }) {
  try {
    const ctx = need(await projectRepo(env, params.id, data.user), "manage");
    const body = (await readJson(request)) || {};
    let repo;
    if (body.action === "create") {
      const name = repoName(body.name || ctx.project.title);
      repo = await createRepo(ctx.token, { name, description: body.description ?? ctx.project.description, isPrivate: body.private !== false, readme: readmeFor(ctx.project) });
      await save(env, ctx.project.id, repo, data.user.id, true);
    } else if (body.action === "link") {
      const fullName = String(body.fullName || "").trim();
      if (!validFullName(fullName)) throw new GitHubAppError(400, "Choose a repository (owner/name).");
      repo = await repoInfo(ctx.token, fullName);
      await save(env, ctx.project.id, repo, data.user.id, false);
    } else {
      throw new GitHubAppError(400, "Use action create or link.");
    }
    await logActivity(env, { projectId: ctx.project.id, user: data.user, kind: "repo", detail: { action: body.action === "create" ? "created" : "linked", repo: repo.fullName, url: repo.url } }).catch(() => {});
    return json({ repo: { fullName: repo.fullName, url: repo.url, defaultBranch: repo.defaultBranch, private: repo.private, createdByKowari: body.action === "create" } }, 201);
  } catch (err) {
    return repoError(err, json);
  }
}

export async function onRequestDelete({ env, data, params }) {
  const ctx = await projectRepo(env, params.id, data.user);
  if (!ctx) return json({ error: "Project not found." }, 404);
  if (!ctx.canManage) return json({ error: "Only the project's owner can unlink its repository." }, 403);
  await env.DB.prepare("DELETE FROM project_repos WHERE project_id = ?").bind(ctx.project.id).run();
  return json({ ok: true });
}
