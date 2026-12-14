// Project messaging: one conversation per project for its owner and assigned teammates.
// Message bodies are plain text with two kinds of token, which clients turn into chips:
//   @[Ama Mensah](ama@example.com)   a mention of someone on the project
//   #[Draft consent form](task-id)    a reference to one of the project's tasks
// Tokens that don't match a real person or task are turned back into plain text when saved.
import { avatarOf } from "./auth.js";

export const MAX_BODY = 4000;
export const PAGE = 60;
const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[‍️\u{1f3fb}-\u{1f3ff}⃣#*0-9])+$/u;

const MENTION = /@\[([^\]\n]{1,80})\]\(([^)\s]{3,254})\)/g;
const TASK = /#\[([^\]\n]{1,200})\]\(([\w-]{8,64})\)/g;

// Clean a body: keep tokens for real people and tasks; return the mentioned emails
export function cleanBody(body, { people = [], taskIds = [] } = {}) {
  let text = String(body || "").replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim().slice(0, MAX_BODY);
  const emails = new Map(people.map((p) => [p.email.toLowerCase(), p]));
  const mentions = new Set();
  text = text.replace(MENTION, (all, name, email) => {
    const person = emails.get(email.toLowerCase());
    if (!person) return "@" + name;
    mentions.add(person.email);
    return `@[${person.name}](${person.email})`;
  });
  const tasks = new Set(taskIds);
  text = text.replace(TASK, (all, title, id) => (tasks.has(id) ? `#[${title.replace(/[\]]/g, "")}](${id})` : "#" + title));
  return { body: text, mentions: [...mentions] };
}

export const validEmoji = (e) => typeof e === "string" && e.length <= 16 && EMOJI.test(e);

// Plain text for previews and notifications
export const plainText = (body) => String(body || "").replace(MENTION, "@$1").replace(TASK, "#$1");

export async function loadMessages(env, projectId, me, { since = null, before = null, limit = PAGE } = {}) {
  const where = ["m.project_id = ?"];
  const args = [projectId];
  if (since) { where.push("m.updated_at > ?"); args.push(since); }
  if (before) { where.push("m.created_at < ?"); args.push(before); }
  const order = since ? "ORDER BY m.created_at ASC LIMIT 500" : `ORDER BY m.created_at DESC LIMIT ${Math.min(limit, PAGE)}`;
  const { results } = await env.DB.prepare(
    `SELECT m.*, u.name, u.email, u.avatar_style, u.avatar_seed,
       r.body AS reply_body, r.deleted_at AS reply_deleted, ru.name AS reply_name
     FROM project_messages m LEFT JOIN users u ON u.id = m.user_id
     LEFT JOIN project_messages r ON r.id = m.reply_to LEFT JOIN users ru ON ru.id = r.user_id
     WHERE ${where.join(" AND ")} ${order}`,
  ).bind(...args).all();
  const rows = since ? results : results.reverse();
  const ids = rows.map((r) => r.id);
  const reactions = {};
  if (ids.length) {
    const { results: rx } = await env.DB.prepare(
      `SELECT x.message_id, x.emoji, x.user_id, u.name FROM message_reactions x JOIN users u ON u.id = x.user_id
       WHERE x.message_id IN (${ids.map(() => "?").join(", ")}) ORDER BY x.created_at, x.rowid`,
    ).bind(...ids).all();
    for (const r of rx) {
      const list = (reactions[r.message_id] ||= []);
      let entry = list.find((e) => e.emoji === r.emoji);
      if (!entry) list.push((entry = { emoji: r.emoji, count: 0, mine: false, names: [] }));
      entry.count++;
      entry.names.push(r.name);
      if (r.user_id === me.id) entry.mine = true;
    }
  }
  return rows.map((m) => shapeMessage(m, me, reactions[m.id] || []));
}

export function shapeMessage(m, me, reactions = []) {
  const deleted = Boolean(m.deleted_at);
  const mentions = JSON.parse(m.mentions || "[]");
  return {
    id: m.id,
    body: deleted ? "" : m.body,
    author: { name: m.name || "Someone", email: m.email || null, avatar: m.user_id ? avatarOf({ id: m.user_id, avatar_style: m.avatar_style, avatar_seed: m.avatar_seed }) : null },
    mine: m.user_id === me.id,
    agent: m.agent || null,
    createdAt: m.created_at, updatedAt: m.updated_at, editedAt: m.edited_at || null, deleted,
    replyTo: m.reply_to ? { id: m.reply_to, name: m.reply_name || "Someone", excerpt: m.reply_deleted ? "Message deleted" : plainText(m.reply_body || "").slice(0, 140) } : null,
    reactions: deleted ? [] : reactions,
    mentionsMe: !deleted && mentions.includes(me.email),
  };
}

// Unread messages (from others) and unread mentions of me in a project
export async function unreadCounts(env, projectId, me) {
  const read = await env.DB.prepare("SELECT last_read_at FROM project_reads WHERE project_id = ? AND user_id = ?").bind(projectId, me.id).first();
  const since = read ? read.last_read_at : 0;
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS unread, SUM(CASE WHEN mentions LIKE ? THEN 1 ELSE 0 END) AS mentions FROM project_messages
     WHERE project_id = ? AND created_at > ? AND (user_id IS NULL OR user_id != ?) AND deleted_at IS NULL`,
  ).bind(`%"${me.email.replace(/[%_"]/g, "")}"%`, projectId, since, me.id).first();
  return { unread: row.unread || 0, mentions: row.mentions || 0, lastReadAt: since };
}
