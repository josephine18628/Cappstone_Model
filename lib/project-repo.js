// A project's GitHub repository, from one person's point of view: which repository, which GitHub access to use
// (theirs; for a public repository, Kowari's read-only search token if they haven't connected), and what
// they may do. Owners link, create and unlink; owners and teammates commit; supervisors read.
import { visibleProject } from "./team.js";
import { userToken, GitHubAppError } from "./github-app.js";
import { githubToken } from "./github.js";

export async function projectRepo(env, projectId, user) {
  const access = await visibleProject(env, projectId, user);
  if (!access) return null;
  const repo = await env.DB.prepare("SELECT * FROM project_repos WHERE project_id = ?").bind(access.project.id).first();
  let token = null;
  try {
    token = await userToken(env, user.id);
  } catch {
    token = null;
  }
  const isOwner = access.role === "owner";
  return {
    access,
    project: access.project,
    repo: repo ? { fullName: repo.full_name, url: repo.html_url, defaultBranch: repo.default_branch, private: Boolean(repo.private), createdByKowari: Boolean(repo.created_by_kowari), linkedAt: repo.linked_at } : null,
    token,
    // Reading a public repository works without connecting (Kowari's search token, read-only)
    readToken: token || (repo && !repo.private ? githubToken(env) || null : null),
    canManage: isOwner,
    canWrite: Boolean(token) && !access.supervisor,
    isOwner,
    supervisor: Boolean(access.supervisor),
  };
}

// Throws the plain reason a person can't do something
export function need(ctx, what) {
  if (!ctx) throw new GitHubAppError(404, "Project not found.");
  if (what !== "manage" && !ctx.repo) throw new GitHubAppError(404, "This project has no repository yet.", "no_repo");
  if (what === "manage" && !ctx.canManage) throw new GitHubAppError(403, "Only the project's owner can link or create its repository.");
  if (what === "write" && ctx.supervisor) throw new GitHubAppError(403, "Supervisors can read the repository but not change it.");
  if ((what === "write" || what === "manage") && !ctx.token) throw new GitHubAppError(401, "Connect your GitHub account first.", "not_connected");
  if (what === "read" && !ctx.readToken) throw new GitHubAppError(401, ctx.repo && ctx.repo.private ? "This repository is private: connect your GitHub account to see it." : "Connect your GitHub account to see this repository.", "not_connected");
  return ctx;
}

// Errors as JSON responses with a reason a person can act on
export function repoError(err, json) {
  if (err instanceof GitHubAppError || err.status) return json({ error: err.message, code: err.code || null }, err.status && err.status >= 400 && err.status < 600 ? err.status : 502);
  return json({ error: "GitHub didn't respond. Try again." }, 502);
}
