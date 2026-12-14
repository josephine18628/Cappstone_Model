// Several files in one commit: POST { files: [{ path, content } | { path, delete: true }], message, branch? }
import { json, readJson } from "../../../../../lib/auth.js";
import { projectRepo, need, repoError } from "../../../../../lib/project-repo.js";
import { commitFiles, safeRepoPath, GitHubAppError } from "../../../../../lib/github-app.js";
import { logActivity } from "../../../../../lib/tasks.js";

export const MAX_FILES = 50;
const MAX_TOTAL = 3_000_000;

export function cleanFiles(list) {
  if (!Array.isArray(list) || !list.length) throw new GitHubAppError(400, "Send at least one file.");
  if (list.length > MAX_FILES) throw new GitHubAppError(400, `At most ${MAX_FILES} files in one commit.`);
  let total = 0;
  const seen = new Set();
  return list.map((f) => {
    const path = safeRepoPath(f && f.path);
    if (!path) throw new GitHubAppError(400, `“${f && f.path}” isn't a valid file path.`);
    if (seen.has(path)) throw new GitHubAppError(400, `${path} is listed twice.`);
    seen.add(path);
    if (f.delete) return { path, delete: true };
    if (typeof f.content !== "string") throw new GitHubAppError(400, `Send the content of ${path}.`);
    total += f.content.length;
    if (total > MAX_TOTAL) throw new GitHubAppError(400, "That's too much at once (3 MB per commit).");
    return { path, content: f.content };
  });
}

export async function onRequestPost({ request, env, data, params }) {
  try {
    const ctx = need(await projectRepo(env, params.id, data.user), "write");
    const body = (await readJson(request)) || {};
    const files = cleanFiles(body.files);
    const message = String(body.message || "").trim() || `Update ${files.length} file${files.length === 1 ? "" : "s"}`;
    const out = await commitFiles(ctx.token, ctx.repo.fullName, { files, message, branch: body.branch || ctx.repo.defaultBranch });
    await logActivity(env, { projectId: ctx.project.id, user: data.user, kind: "commit", detail: { message, files: files.length, url: out.url } }).catch(() => {});
    return json(out, 201);
  } catch (err) {
    return repoError(err, json);
  }
}
