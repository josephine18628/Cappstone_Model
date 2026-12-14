import { json, readJson } from "../../../lib/auth.js";
import { visibleProject, cleanText } from "../../../lib/team.js";
import { TEMPLATES, shape, isSheet } from "../../../lib/documents.js";
import { featuresFor } from "../../../lib/features.js";
import { SHEET_TEMPLATES } from "../../../lib/sheets/templates.js";

const MAX_DOCUMENTS = 200;

// My documents, plus documents in projects I'm assigned to
export async function onRequestGet({ env, data }) {
  const me = data.user;
  const { results } = await env.DB.prepare(
    `SELECT d.*, u.name AS owner_name, p.title AS project_title, e.name AS editor_name FROM documents d
     JOIN users u ON u.id = d.owner_id
     LEFT JOIN projects p ON p.id = d.project_id
     LEFT JOIN users e ON e.id = d.last_edited_by
     WHERE d.template NOT LIKE 'note-%' AND (d.owner_id = ?1 OR (d.project_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM project_members pm JOIN team_members t ON t.owner_id = d.owner_id AND t.member_id = ?1
       WHERE pm.project_id = d.project_id AND pm.email = ?2)))
     ORDER BY d.updated_at DESC`
  ).bind(me.id, me.email).all();
  return json({
    documents: results.map((d) => shape(d, { role: d.owner_id === me.id ? "owner" : "editor", ownerName: d.owner_name, projectTitle: d.project_title, lastEditedBy: d.editor_name })),
  });
}

export async function onRequestPost({ request, env, data }) {
  const body = (await readJson(request)) || {};
  const template = TEMPLATES.includes(body.template) ? body.template : "blank";
  if (isSheet(template) && !(await featuresFor(env, data.user)).sheets) return json({ error: "Spreadsheets aren't switched on for your account." }, 403);
  const DEFAULT_TITLES = { ashesi: "Applied Project Report", proposal: "Capstone Proposal", "latex-ashesi": "Applied Project Report", "latex-ieee": "IEEE Paper", "latex-article": "LaTeX Article", ...Object.fromEntries(Object.entries(SHEET_TEMPLATES).map(([id, t]) => [id, t.title])) };
  const title = cleanText(body.title, 200) || DEFAULT_TITLES[template] || "Untitled";
  let projectId = null;
  if (body.projectId) {
    const access = await visibleProject(env, body.projectId, data.user);
    if (!access || access.role !== "owner") return json({ error: "You can only add documents to your own projects." }, 403);
    projectId = access.project.id;
  }
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM documents WHERE owner_id = ?").bind(data.user.id).first();
  if (n >= MAX_DOCUMENTS) return json({ error: `You can have up to ${MAX_DOCUMENTS} documents.` }, 400);
  const now = Date.now();
  const doc = { id: crypto.randomUUID(), owner_id: data.user.id, project_id: projectId, title, template, created_at: now, updated_at: now };
  await env.DB.prepare("INSERT INTO documents (id, owner_id, project_id, title, template, created_at, updated_at, last_edited_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(doc.id, doc.owner_id, doc.project_id, doc.title, doc.template, now, now, data.user.id).run();
  return json({ document: shape(doc, { role: "owner" }) }, 201);
}
