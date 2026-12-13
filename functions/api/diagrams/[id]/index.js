import { json, readJson } from "../../../../lib/auth.js";
import { visibleProject, cleanText } from "../../../../lib/team.js";
import { TYPES, MAX_SOURCE, diagramAccess, render, shapeDiagram } from "../../../../lib/diagrams.js";

export async function onRequestGet({ env, data, params }) {
  const access = await diagramAccess(env, params.id, data.user);
  if (!access) return json({ error: "Diagram not found." }, 404);
  const d = access.diagram;
  const project = d.project_id ? await env.DB.prepare("SELECT id, title FROM projects WHERE id = ?").bind(d.project_id).first() : null;
  return json({ diagram: shapeDiagram(d, { role: access.role, source: d.source, project, hasPreview: Boolean(d.svg) }), types: TYPES });
}

// Any collaborator: title, type, source (re-rendered and stored). Owner only: projectId.
export async function onRequestPatch({ request, env, data, params }) {
  const access = await diagramAccess(env, params.id, data.user);
  if (!access) return json({ error: "Diagram not found." }, 404);
  const d = access.diagram;
  const body = (await readJson(request)) || {};
  const sets = [];
  const values = [];
  if ("title" in body) { sets.push("title = ?"); values.push(cleanText(body.title, 120) || "Untitled diagram"); }
  const type = "type" in body ? body.type : d.type;
  if (!TYPES[type]) return json({ error: "Choose a diagram type." }, 400);
  if ("type" in body) { sets.push("type = ?"); values.push(type); }
  let renderError = null;
  if ("source" in body || "type" in body) {
    const source = "source" in body ? String(body.source || "").slice(0, MAX_SOURCE) : d.source;
    if ("source" in body) { sets.push("source = ?"); values.push(source); }
    if (source.trim()) {
      const result = await render(type, source);
      // Keep the last good picture when the new source doesn't draw
      if (result.svg) { sets.push("svg = ?"); values.push(result.svg); } else renderError = result.error;
    }
  }
  if ("projectId" in body) {
    if (access.role !== "owner") return json({ error: "Only the owner can move this diagram." }, 403);
    let projectId = null;
    if (body.projectId) {
      const project = await visibleProject(env, String(body.projectId), data.user);
      if (!project || project.role !== "owner") return json({ error: "You can only add diagrams to your own projects." }, 403);
      projectId = project.project.id;
    }
    sets.push("project_id = ?");
    values.push(projectId);
  }
  sets.push("updated_at = ?", "updated_by = ?");
  values.push(Date.now(), data.user.id);
  await env.DB.prepare(`UPDATE diagrams SET ${sets.join(", ")} WHERE id = ?`).bind(...values, d.id).run();
  return json({ ok: true, renderError });
}

export async function onRequestDelete({ env, data, params }) {
  const access = await diagramAccess(env, params.id, data.user);
  if (!access) return json({ error: "Diagram not found." }, 404);
  if (access.role !== "owner") return json({ error: "Only the owner can delete this diagram." }, 403);
  await env.DB.prepare("DELETE FROM diagrams WHERE id = ?").bind(access.diagram.id).run();
  return json({ ok: true });
}
