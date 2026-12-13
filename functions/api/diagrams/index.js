import { json, readJson } from "../../../lib/auth.js";
import { visibleProject, cleanText } from "../../../lib/team.js";
import { TYPES, MAX_SOURCE, MAX_DIAGRAMS, render, shapeDiagram } from "../../../lib/diagrams.js";

// My diagrams, plus diagrams in projects I'm assigned to
export async function onRequestGet({ env, data }) {
  const me = data.user;
  const { results } = await env.DB.prepare(
    `SELECT d.id, d.owner_id, d.project_id, d.title, d.type, d.created_at, d.updated_at, d.svg, u.name AS owner_name, p.title AS project_title, e.name AS editor_name
     FROM diagrams d JOIN users u ON u.id = d.owner_id
     LEFT JOIN projects p ON p.id = d.project_id
     LEFT JOIN users e ON e.id = d.updated_by
     WHERE d.owner_id = ?1 OR (d.project_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM project_members pm JOIN team_members t ON t.owner_id = d.owner_id AND t.member_id = ?1
       WHERE pm.project_id = d.project_id AND pm.email = ?2))
     ORDER BY d.updated_at DESC`
  ).bind(me.id, me.email).all();
  return json({
    diagrams: results.map((d) => shapeDiagram(d, {
      role: d.owner_id === me.id ? "owner" : "editor", ownerName: d.owner_name, projectTitle: d.project_title,
      lastEditedBy: d.editor_name, hasPreview: Boolean(d.svg),
    })),
    types: TYPES,
  });
}

// { title, type, source, projectId }
export async function onRequestPost({ request, env, data }) {
  const body = (await readJson(request)) || {};
  if (!TYPES[body.type]) return json({ error: "Choose a diagram type." }, 400);
  const source = typeof body.source === "string" ? body.source.slice(0, MAX_SOURCE) : "";
  let projectId = null;
  if (body.projectId) {
    const access = await visibleProject(env, body.projectId, data.user);
    if (!access || access.role !== "owner") return json({ error: "You can only add diagrams to your own projects." }, 403);
    projectId = access.project.id;
  }
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM diagrams WHERE owner_id = ?").bind(data.user.id).first();
  if (n >= MAX_DIAGRAMS) return json({ error: `You can have up to ${MAX_DIAGRAMS} diagrams.` }, 400);
  const rendered = source.trim() ? await render(body.type, source) : {};
  const now = Date.now();
  const d = { id: crypto.randomUUID(), owner_id: data.user.id, project_id: projectId, title: cleanText(body.title, 120) || "Untitled diagram", type: body.type, created_at: now, updated_at: now };
  await env.DB.prepare("INSERT INTO diagrams (id, owner_id, project_id, title, type, source, svg, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(d.id, d.owner_id, d.project_id, d.title, d.type, source, rendered.svg || null, now, now, data.user.id).run();
  return json({ diagram: shapeDiagram(d, { role: "owner" }) }, 201);
}
