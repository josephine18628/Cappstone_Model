// A folder of the project's repository: GET ?path=&ref=
import { json } from "../../../../../lib/auth.js";
import { projectRepo, need, repoError } from "../../../../../lib/project-repo.js";
import { listFolder, safeRepoPath, branches } from "../../../../../lib/github-app.js";

export async function onRequestGet({ request, env, data, params }) {
  try {
    const ctx = need(await projectRepo(env, params.id, data.user), "read");
    const url = new URL(request.url);
    const path = safeRepoPath(url.searchParams.get("path"));
    if (path === null) return json({ error: "That path isn't allowed." }, 400);
    const ref = url.searchParams.get("ref") || ctx.repo.defaultBranch;
    const [entries, refs] = await Promise.all([listFolder(ctx.readToken, ctx.repo.fullName, path, ref), url.searchParams.get("branches") ? branches(ctx.readToken, ctx.repo.fullName).catch(() => []) : null]);
    return json({ path, ref, entries, ...(refs ? { branches: refs } : {}) });
  } catch (err) {
    // A brand-new empty repository has no folders yet
    if (err.status === 404 && /empty/i.test(err.github || "")) return json({ path: "", ref: null, entries: [], empty: true });
    return repoError(err, json);
  }
}
