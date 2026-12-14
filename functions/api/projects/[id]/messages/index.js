// A project's conversation. GET ?since=<ms> returns everything new or changed since then (for live
// updates); ?before=<ms> pages back; ?count=1 returns just the unread counts. POST sends a message.
import { json, readJson } from "../../../../../lib/auth.js";
import { visibleProject } from "../../../../../lib/team.js";
import { projectPeople } from "../../../../../lib/milestones.js";
import { cleanBody, loadMessages, unreadCounts, shapeMessage, PAGE } from "../../../../../lib/messages.js";

const MAX_PER_HOUR = 300;

export async function onRequestGet({ request, env, data, params }) {
  const access = await visibleProject(env, params.id, data.user);
  if (!access) return json({ error: "Project not found." }, 404);
  const q = new URL(request.url).searchParams;
  const counts = await unreadCounts(env, access.project.id, data.user);
  if (q.get("count")) return json(counts);
  const since = Number(q.get("since")) || null;
  const before = Number(q.get("before")) || null;
  const messages = await loadMessages(env, access.project.id, data.user, { since, before });
  const out = { messages, ...counts, now: Date.now(), more: !since && messages.length === PAGE };
  if (!since) {
    const [people, tasks] = await Promise.all([
      projectPeople(env, access.project),
      env.DB.prepare("SELECT id, title, status FROM tasks WHERE project_id = ? ORDER BY updated_at DESC LIMIT 300").bind(access.project.id).all(),
    ]);
    out.people = people;
    out.tasks = tasks.results;
  }
  return json(out);
}

export async function onRequestPost({ request, env, data, params }) {
  const access = await visibleProject(env, params.id, data.user);
  if (!access) return json({ error: "Project not found." }, 404);
  const project = access.project;
  const input = (await readJson(request)) || {};
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM project_messages WHERE user_id = ? AND created_at > ?").bind(data.user.id, Date.now() - 3600000).first();
  if (recent.n >= MAX_PER_HOUR) return json({ error: "That's a lot of messages in an hour. Take a breather and try again soon." }, 429);
  const [people, tasks] = await Promise.all([
    projectPeople(env, project),
    env.DB.prepare("SELECT id FROM tasks WHERE project_id = ?").bind(project.id).all(),
  ]);
  const { body, mentions } = cleanBody(input.body, { people, taskIds: tasks.results.map((t) => t.id) });
  if (!body) return json({ error: "Write a message first." }, 400);
  let replyTo = null;
  if (input.replyTo) {
    const parent = await env.DB.prepare("SELECT id FROM project_messages WHERE id = ? AND project_id = ?").bind(String(input.replyTo), project.id).first();
    if (!parent) return json({ error: "The message you're replying to isn't here any more." }, 400);
    replyTo = parent.id;
  }
  const now = Date.now();
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO project_messages (id, project_id, user_id, body, reply_to, mentions, agent, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(id, project.id, data.user.id, body, replyTo, JSON.stringify(mentions), data.agent || null, now, now),
    // Sending a message means you've read the conversation
    env.DB.prepare("INSERT INTO project_reads (project_id, user_id, last_read_at) VALUES (?, ?, ?) ON CONFLICT(project_id, user_id) DO UPDATE SET last_read_at = excluded.last_read_at")
      .bind(project.id, data.user.id, now),
  ]);
  const [message] = await loadMessages(env, project.id, data.user, { since: now - 1 });
  return json({ message: message || shapeMessage({ id, body, user_id: data.user.id, name: data.user.name, email: data.user.email, mentions: JSON.stringify(mentions), created_at: now, updated_at: now }, data.user) }, 201);
}
