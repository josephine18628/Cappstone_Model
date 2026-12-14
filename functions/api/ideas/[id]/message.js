// The student says something; the coach answers (and learns)
import { json, readJson } from "../../../../lib/auth.js";
import * as ai from "../../../../lib/ai.js";
import { LIMITS, retryAfter, recordAttempt, tooManyRequests } from "../../../../lib/ratelimit.js";
import { loadChat, loadProfile, listMessages, listIdeas, addMessage, saveChat, publicChat } from "../../../../lib/ideas/store.js";
import { coachTurn } from "../../../../lib/ideas/coach.js";

export async function onRequestPost({ request, env, data, params }) {
  const chat = await loadChat(env, params.id, data.user.id);
  if (!chat) return json({ error: "Chat not found." }, 404);
  if (chat.status === "researching") return json({ error: "Hold on: the research is still running." }, 409);
  const body = (await readJson(request)) || {};
  const text = typeof body.text === "string" ? body.text.trim().slice(0, 4000) : "";
  if (!text) return json({ error: "Write a message first." }, 400);
  const wait = await retryAfter(env, LIMITS.ideaMessage, data.user.id);
  if (wait) return tooManyRequests(wait, "That's a lot of messages in an hour.");
  await recordAttempt(env, LIMITS.ideaMessage, data.user.id);

  const userMessage = await addMessage(env, chat.id, "user", text, body.focusIdeaId ? { focusIdeaId: String(body.focusIdeaId).slice(0, 64) } : null);
  const [profile, messages, allIdeas] = await Promise.all([loadProfile(env, data.user), listMessages(env, chat.id), listIdeas(env, chat.id)]);
  // The coach discusses the latest batch plus anything the student liked
  const latest = allIdeas.length ? Math.max(...allIdeas.map((i) => i.batch)) : 0;
  const ideas = allIdeas.filter((i) => (i.batch === latest || i.status === "liked" || i.status === "chosen") && i.status !== "dismissed");
  let turn;
  try {
    turn = await coachTurn(env, ai, { chat, profile, messages, ideas, meta: { userId: data.user.id, chatId: chat.id } });
  } catch {
    return json({ error: "The coach couldn't answer just now. Try sending that again.", userMessage }, 503);
  }
  const reply = await addMessage(env, chat.id, "assistant", turn.reply, { quickReplies: turn.quickReplies, ready: turn.ready, readiness: turn.readiness, actions: turn.actions });
  // Name the chat after what it's about once the coach knows
  const title = chat.title === "Finding an idea" || chat.title === "My idea" ? (turn.brief.existing_idea?.summary || (turn.brief.interests || []).slice(0, 2).join(" & ") || chat.title).slice(0, 60) : chat.title;
  await saveChat(env, chat.id, { brief: turn.brief, coverage: turn.coverage, title });
  const fresh = await loadChat(env, chat.id, data.user.id);
  return json({ userMessage, reply, chat: publicChat(fresh) });
}
