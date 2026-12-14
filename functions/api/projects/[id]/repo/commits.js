// Recent commits (optionally for one path): GET ?path=&ref=
import { json } from "../../../../../lib/auth.js";
import { projectRepo, need, repoError } from "../../../../../lib/project-repo.js";
import { recentCommits, safeRepoPath } from "../../../../../lib/github-app.js";

export async function onRequestGet({ request, env, data, params }) {
  try {
    const ctx = need(await projectRepo(env, params.id, data.user), "read");
    const url = new URL(request.url);
    const path = url.searchParams.get("path") ? safeRepoPath(url.searchParams.get("path")) : "";
    if (path === null) return json({ error: "That path isn't allowed." }, 400);
    return json({ commits: await recentCommits(ctx.readToken, ctx.repo.fullName, { path, ref: url.searchParams.get("ref") || ctx.repo.defaultBranch }) });
  } catch (err) {
    if (err.status === 409) return json({ commits: [] }); // an empty repository
    return repoError(err, json);
  }
}
