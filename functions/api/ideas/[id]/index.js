import { json, readJson } from "../../../../lib/auth.js";
import { cleanText } from "../../../../lib/team.js";
import { TRACK_IDS } from "../../../../lib/ideas/brief.js";
import { loadChat, listMessages, listIdeas, saveChat, publicChat } from "../../../../lib/ideas/store.js";

// A run that died (closed tab, crash) shouldn't leave the chat stuck on "researching"
const STALE_MS = 6 * 60 * 1000;

export async function onRequestGet({ env, data, params }) {
  let chat = await loadChat(env, params.id, data.user.id);
  if (!chat) return json({ error: "Chat not found." }, 404);
  if (chat.status === "researching" && Date.now() - (chat.researchStartedAt || 0) > STALE_MS) {
    const hasIdeas = await env.DB.prepare("SELECT 1 FROM ideas WHERE chat_id = ? LIMIT 1").bind(chat.id).first();
    await saveChat(env, chat.id, { status: hasIdeas ? "ideas" : "interview", researchError: "The last search didn't finish. Please run it again." });
    chat = await loadChat(env, params.id, data.user.id);
  }
  const [messages, ideas] = await Promise.all([listMessages(env, chat.id), listIdeas(env, chat.id)]);
  return json({ chat: publicChat(chat), messages, ideas });
}

// Rename, or change the tracks the next search covers
export async function onRequestPatch({ request, env, data, params }) {
  const chat = await loadChat(env, params.id, data.user.id);
  if (!chat) return json({ error: "Chat not found." }, 404);
  const body = (await readJson(request)) || {};
  const fields = {};
  if (body.title !== undefined) fields.title = cleanText(body.title, 80) || chat.title;
  if (Array.isArray(body.tracks)) {
    fields.tracks = [...new Set(body.tracks.filter((t) => TRACK_IDS.includes(t)))];
    fields.brief = { ...chat.brief, tracks: fields.tracks };
  }
  await saveChat(env, chat.id, fields);
  return json({ ok: true });
}

export async function onRequestDelete({ env, data, params }) {
  const chat = await loadChat(env, params.id, data.user.id);
  if (!chat) return json({ error: "Chat not found." }, 404);
  await env.DB.prepare("DELETE FROM idea_chats WHERE id = ?").bind(chat.id).run();
  return json({ ok: true });
}
