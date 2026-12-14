// Everything in a project, for its workspace page: the idea behind it, documents, the papers and datasets
// collected for it, diagrams, files, milestones and people. Visible to the owner and assigned teammates.
import { json, avatarOf } from "../../../../lib/auth.js";
import { visibleProject } from "../../../../lib/team.js";

const parse = (s, fallback) => {
  try {
    return s ? JSON.parse(s) : fallback;
  } catch {
    return fallback;
  }
};

export async function onRequestGet({ env, data, params }) {
  const access = await visibleProject(env, params.id, data.user);
  if (!access) return json({ error: "Project not found." }, 404);
  const p = access.project;
  const id = p.id;
  const [owner, people, docs, files, diagrams, collections, milestones, chat] = await Promise.all([
    env.DB.prepare("SELECT id, name, email, avatar_style, avatar_seed FROM users WHERE id = ?").bind(p.owner_id).first(),
    env.DB.prepare(
      `SELECT pm.email, pm.role AS project_role, u.id, u.name, u.avatar_style, u.avatar_seed FROM project_members pm
       LEFT JOIN users u ON u.email = pm.email WHERE pm.project_id = ? ORDER BY pm.added_at`
    ).bind(id).all(),
    env.DB.prepare("SELECT d.id, d.title, d.template, d.updated_at, u.name AS editor FROM documents d LEFT JOIN users u ON u.id = d.last_edited_by WHERE d.project_id = ? AND d.template NOT LIKE 'note-%' ORDER BY d.updated_at DESC").bind(id).all(),
    env.DB.prepare("SELECT id, name, kind, size, created_at, updated_at FROM files WHERE project_id = ? ORDER BY COALESCE(updated_at, created_at) DESC").bind(id).all(),
    env.DB.prepare("SELECT id, title, type, updated_at, svg IS NOT NULL AS has_preview FROM diagrams WHERE project_id = ? ORDER BY updated_at DESC").bind(id).all(),
    env.DB.prepare("SELECT id, name, description, user_id FROM collections WHERE project_id = ? ORDER BY created_at").bind(id).all(),
    env.DB.prepare("SELECT id, title, description, due_date, status, assignee_email FROM milestones WHERE project_id = ? ORDER BY due_date IS NULL, due_date").bind(id).all(),
    access.role === "owner" ? env.DB.prepare("SELECT id FROM idea_chats WHERE project_id = ? AND user_id = ? LIMIT 1").bind(id, data.user.id).first() : null,
  ]);
  const collectionItems = await Promise.all(collections.results.map((c) =>
    env.DB.prepare("SELECT p.data FROM collection_papers cp JOIN papers p ON p.id = cp.paper_id WHERE cp.collection_id = ? ORDER BY cp.added_at").bind(c.id).all()
  ));
  return json({
    project: {
      id, title: p.title, description: p.description, stage: p.stage, track: p.track || null, idea: parse(p.idea, null),
      createdAt: p.created_at, updatedAt: p.updated_at, role: access.role, supervisor: Boolean(access.supervisor), ideaChatId: chat ? chat.id : null,
    },
    owner: owner ? { name: owner.name, email: owner.email, avatar: avatarOf(owner) } : null,
    members: people.results.map((m) => ({ email: m.email, name: m.name || null, avatar: m.id ? avatarOf(m) : null, role: m.project_role || "member" })),
    documents: docs.results.map((d) => ({ id: d.id, title: d.title, template: d.template, updatedAt: d.updated_at, lastEditedBy: d.editor })),
    files: files.results.map((f) => ({ id: f.id, name: f.name, kind: f.kind, size: f.size, updatedAt: f.updated_at || f.created_at })),
    diagrams: diagrams.results.map((d) => ({ id: d.id, title: d.title, type: d.type, updatedAt: d.updated_at, hasPreview: Boolean(d.has_preview) })),
    collections: collections.results.map((c, i) => ({ id: c.id, name: c.name, description: c.description, mine: c.user_id === data.user.id, items: collectionItems[i].results.map((r) => parse(r.data, null)).filter(Boolean) })),
    milestones: milestones.results.map((m) => ({ id: m.id, title: m.title, description: m.description, dueDate: m.due_date, status: m.status, assignee: m.assignee_email })),
  });
}
