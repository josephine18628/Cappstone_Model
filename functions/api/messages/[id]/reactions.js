// React to a message with an emoji (sending the same emoji again removes it)
import { json, readJson } from "../../../../lib/auth.js";
import { validEmoji } from "../../../../lib/messages.js";
import { messageAccess } from "./index.js";

export async function onRequestPost({ request, env, data, params }) {
  const access = await messageAccess(env, params.id, data.user);
  if (!access || access.message.deleted_at) return json({ error: "Message not found." }, 404);
  const emoji = ((await readJson(request)) || {}).emoji;
  if (!validEmoji(emoji)) return json({ error: "That isn't an emoji." }, 400);
  const id = access.message.id;
  const existing = await env.DB.prepare("SELECT 1 FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?").bind(id, data.user.id, emoji).first();
  const { n } = await env.DB.prepare("SELECT COUNT(DISTINCT emoji) AS n FROM message_reactions WHERE message_id = ?").bind(id).first();
  if (!existing && n >= 20) return json({ error: "This message has plenty of reactions already." }, 400);
  const now = Date.now();
  await env.DB.batch([
    existing
      ? env.DB.prepare("DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?").bind(id, data.user.id, emoji)
      : env.DB.prepare("INSERT INTO message_reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)").bind(id, data.user.id, emoji, now),
    env.DB.prepare("UPDATE project_messages SET updated_at = ? WHERE id = ?").bind(now, id),
  ]);
  return json({ ok: true, reacted: !existing });
}
