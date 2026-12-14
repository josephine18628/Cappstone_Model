// My projects and projects I've been assigned to in other people's teams
import { json, readJson, avatarOf } from "../../../lib/auth.js";
import { STAGES, cleanText, cleanBlock } from "../../../lib/team.js";

const MAX_PROJECTS = 50;

// Each assigned email shown as a teammate, a pending invite, or someone no longer on the team
async function membersByProject(env, ownerId, projectIds) {
  if (!projectIds.length) return {};
  const { results } = await env.DB.prepare(
    `SELECT pm.project_id, pm.email, pm.role, u.id AS user_id, u.name, u.avatar_style, u.avatar_seed,
       EXISTS (SELECT 1 FROM team_members t WHERE t.owner_id = ?1 AND t.member_id = u.id) AS on_team,
       EXISTS (SELECT 1 FROM invites i WHERE i.owner_id = ?1 AND i.email = pm.email AND i.status = 'pending') AS invited
     FROM project_members pm LEFT JOIN users u ON u.email = pm.email
     WHERE pm.project_id IN (${projectIds.map((_, i) => `?${i + 2}`).join(",")}) ORDER BY pm.added_at`
  ).bind(ownerId, ...projectIds).all();
  const map = {};
  for (const r of results) {
    const status = r.on_team ? "member" : r.invited ? "invited" : "removed";
    if (status === "removed") continue;
    (map[r.project_id] ||= []).push({ email: r.email, name: r.on_team ? r.name : null, avatar: r.on_team ? avatarOf({ ...r, id: r.user_id }) : null, status, role: r.role || "member" });
  }
  return map;
}

const shape = (p, members, extra = {}) => ({
  id: p.id, title: p.title, description: p.description, stage: p.stage, createdAt: p.created_at, updatedAt: p.updated_at, members: members || [], ...extra,
});

export async function onRequestGet({ env, data }) {
  const me = data.user;
  const { results: owned } = await env.DB.prepare("SELECT * FROM projects WHERE owner_id = ? ORDER BY updated_at DESC").bind(me.id).all();
  const { results: shared } = await env.DB.prepare(
    `SELECT p.*, u.name AS owner_name, u.email AS owner_email FROM projects p
     JOIN project_members pm ON pm.project_id = p.id AND pm.email = ?1
     JOIN team_members t ON t.owner_id = p.owner_id AND t.member_id = ?2
     JOIN users u ON u.id = p.owner_id ORDER BY p.updated_at DESC`
  ).bind(me.email, me.id).all();
  const ownedMembers = await membersByProject(env, me.id, owned.map((p) => p.id));
  const sharedMembers = {};
  for (const p of shared) Object.assign(sharedMembers, await membersByProject(env, p.owner_id, [p.id]));
  return json({
    stages: STAGES,
    owned: owned.map((p) => shape(p, ownedMembers[p.id], { role: "owner" })),
    shared: shared.map((p) => shape(p, sharedMembers[p.id], { role: "member", owner: { name: p.owner_name, email: p.owner_email } })),
  });
}

export async function onRequestPost({ request, env, data }) {
  const body = (await readJson(request)) || {};
  const title = cleanText(body.title, 140);
  if (!title) return json({ error: "Give the project a title.", field: "title" }, 400);
  const stage = STAGES.includes(body.stage) ? body.stage : "idea";
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM projects WHERE owner_id = ?").bind(data.user.id).first();
  if (n >= MAX_PROJECTS) return json({ error: `You can have up to ${MAX_PROJECTS} projects.` }, 400);
  const now = Date.now();
  const project = { id: crypto.randomUUID(), title, description: cleanBlock(body.description, 2000), stage, created_at: now, updated_at: now };
  await env.DB.prepare("INSERT INTO projects (id, owner_id, title, description, stage, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(project.id, data.user.id, project.title, project.description, project.stage, now, now).run();
  return json({ project: shape(project, [], { role: "owner" }) }, 201);
}
