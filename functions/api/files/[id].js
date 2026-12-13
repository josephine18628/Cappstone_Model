import { json, readJson } from "../../../lib/auth.js";
import { visibleProject } from "../../../lib/team.js";
import { KINDS, fileAccess, fileKey } from "../../../lib/files.js";

// Download (Word) or view (PDF). ?download=1 forces a download.
export async function onRequestGet({ request, env, data, params }) {
  const access = await fileAccess(env, params.id, data.user);
  if (!access) return json({ error: "File not found." }, 404);
  const { file } = access;
  const object = await env.FILES.get(fileKey(file));
  if (!object) return json({ error: "File not found." }, 404);
  const inline = file.kind === "pdf" && !new URL(request.url).searchParams.has("download");
  return new Response(object.body, {
    headers: {
      "Content-Type": KINDS[file.kind].type,
      "Content-Length": String(object.size),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      // Uploaded content never runs as part of the app
      "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:",
    },
  });
}

// Owner only: rename or share with one of your projects
export async function onRequestPatch({ request, env, data, params }) {
  const access = await fileAccess(env, params.id, data.user);
  if (!access) return json({ error: "File not found." }, 404);
  if (access.role !== "owner") return json({ error: "Only the owner can change this file." }, 403);
  const body = (await readJson(request)) || {};
  if (!("projectId" in body)) return json({ error: "Nothing to change." }, 400);
  let projectId = null;
  if (body.projectId) {
    const project = await visibleProject(env, String(body.projectId), data.user);
    if (!project || project.role !== "owner") return json({ error: "You can only add files to your own projects." }, 403);
    projectId = project.project.id;
  }
  await env.DB.prepare("UPDATE files SET project_id = ? WHERE id = ?").bind(projectId, access.file.id).run();
  return json({ ok: true });
}

export async function onRequestDelete({ env, data, params }) {
  const access = await fileAccess(env, params.id, data.user);
  if (!access) return json({ error: "File not found." }, 404);
  if (access.role !== "owner") return json({ error: "Only the owner can delete this file." }, 403);
  await env.FILES.delete(fileKey(access.file));
  await env.DB.prepare("DELETE FROM files WHERE id = ?").bind(access.file.id).run();
  return json({ ok: true });
}
