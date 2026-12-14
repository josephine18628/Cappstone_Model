// A project's notes: typed notes, whiteboards and sticky-note boards. Anyone on the project (team or
// supervisor) can add them; each is a live shared document (stored with documents, kept out of that list).
import { json, readJson } from "../../../../lib/auth.js";
import { visibleProject, cleanText } from "../../../../lib/team.js";

export const NOTE_KINDS = { text: "Note", board: "Whiteboard", stickies: "Sticky notes" };
const MAX_NOTES = 200;

export async function onRequestGet({ env, data, params }) {
  const access = await visibleProject(env, params.id, data.user);
  if (!access) return json({ error: "Project not found." }, 404);
  const { results } = await env.DB.prepare(
    `SELECT d.id, d.title, d.template, d.owner_id, d.created_at, d.updated_at, u.name AS author, e.name AS editor
     FROM documents d LEFT JOIN users u ON u.id = d.owner_id LEFT JOIN users e ON e.id = d.last_edited_by
     WHERE d.project_id = ? AND d.template LIKE 'note-%' ORDER BY d.updated_at DESC`,
  ).bind(access.project.id).all();
  return json({ notes: results.map((n) => ({ id: n.id, title: n.title, kind: n.template.slice(5), author: n.author, editor: n.editor, mine: n.owner_id === data.user.id, createdAt: n.created_at, updatedAt: n.updated_at })) });
}

export async function onRequestPost({ request, env, data, params }) {
  const access = await visibleProject(env, params.id, data.user);
  if (!access) return json({ error: "Project not found." }, 404);
  const body = (await readJson(request)) || {};
  const kind = NOTE_KINDS[body.kind] ? body.kind : "text";
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM documents WHERE project_id = ? AND template LIKE 'note-%'").bind(access.project.id).first();
  if (n >= MAX_NOTES) return json({ error: `A project can have up to ${MAX_NOTES} notes.` }, 400);
  const now = Date.now();
  const note = { id: crypto.randomUUID(), title: cleanText(body.title, 120) || NOTE_KINDS[kind], kind };
  await env.DB.prepare("INSERT INTO documents (id, owner_id, project_id, title, template, created_at, updated_at, last_edited_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(note.id, data.user.id, access.project.id, note.title, "note-" + kind, now, now, data.user.id).run();
  return json({ note: { ...note, author: data.user.name, mine: true, createdAt: now, updatedAt: now } }, 201);
}
