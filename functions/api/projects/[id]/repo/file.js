// One file of the project's repository.
// GET ?path=&ref= → its text and sha. PUT { path, content, message, sha?, branch? } commits it (sha: the
// version being replaced; leave it out to create a file). Committed with the person's own GitHub account.
import { json, readJson } from "../../../../../lib/auth.js";
import { projectRepo, need, repoError } from "../../../../../lib/project-repo.js";
import { readFile, writeFile, safeRepoPath, GitHubAppError } from "../../../../../lib/github-app.js";
import { logActivity } from "../../../../../lib/tasks.js";

const MAX = 900_000;

export async function onRequestGet({ request, env, data, params }) {
  try {
    const ctx = need(await projectRepo(env, params.id, data.user), "read");
    const url = new URL(request.url);
    const path = safeRepoPath(url.searchParams.get("path"));
    if (!path) return json({ error: "Choose a file." }, 400);
    return json({ file: await readFile(ctx.readToken, ctx.repo.fullName, path, url.searchParams.get("ref") || ctx.repo.defaultBranch) });
  } catch (err) {
    return repoError(err, json);
  }
}

export async function onRequestPut({ request, env, data, params }) {
  try {
    const ctx = need(await projectRepo(env, params.id, data.user), "write");
    const body = (await readJson(request)) || {};
    const path = safeRepoPath(body.path);
    if (!path) throw new GitHubAppError(400, "Give the file a path, like src/app.py.");
    if (typeof body.content !== "string") throw new GitHubAppError(400, "Send the file's content.");
    if (body.content.length > MAX) throw new GitHubAppError(400, "That file is too big to edit here (900 KB at most).");
    const message = String(body.message || "").trim() || `${body.sha ? "Update" : "Add"} ${path}`;
    const out = await writeFile(ctx.token, ctx.repo.fullName, { path, content: body.content, message, sha: body.sha || undefined, branch: body.branch || ctx.repo.defaultBranch });
    await logActivity(env, { projectId: ctx.project.id, user: data.user, kind: "commit", detail: { message, path, url: out.commit.url } }).catch(() => {});
    return json(out, body.sha ? 200 : 201);
  } catch (err) {
    return repoError(err, json);
  }
}
