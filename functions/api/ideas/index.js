// Idea chats: list them, or start one. The coach writes the opening message straight away.
import { json, readJson } from "../../../lib/auth.js";
import * as ai from "../../../lib/ai.js";
import { LIMITS, retryAfter, recordAttempt, tooManyRequests } from "../../../lib/ratelimit.js";
import { TRACK_IDS, briefFromProfile, cleanCoverage } from "../../../lib/ideas/brief.js";
import { loadProfile, loadChat, addMessage, saveChat, publicChat } from "../../../lib/ideas/store.js";
import { coachTurn } from "../../../lib/ideas/coach.js";

export async function onRequestGet({ env, data }) {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.mode, c.tracks, c.title, c.status, c.project_id, c.created_at, c.updated_at,
       (SELECT COUNT(*) FROM ideas i WHERE i.chat_id = c.id) AS idea_count, p.title AS project_title
     FROM idea_chats c LEFT JOIN projects p ON p.id = c.project_id WHERE c.user_id = ? ORDER BY c.updated_at DESC LIMIT 100`
  ).bind(data.user.id).all();
  const saved = await env.DB.prepare("SELECT COUNT(*) AS n FROM ideas WHERE user_id = ? AND status IN ('liked', 'chosen')").bind(data.user.id).first();
  return json({
    saved: saved.n,
    chats: results.map((c) => ({ id: c.id, mode: c.mode, tracks: JSON.parse(c.tracks || "[]"), title: c.title, status: c.status, projectId: c.project_id, projectTitle: c.project_title, ideaCount: c.idea_count, createdAt: c.created_at, updatedAt: c.updated_at })),
    profile: await loadProfile(env, data.user),
  });
}

// { mode: "find" | "have", track: "applied" | "entrepreneurship" | "thesis" }
export async function onRequestPost({ request, env, data, waitUntil }) {
  const body = (await readJson(request)) || {};
  const mode = body.mode === "have" ? "have" : "find";
  // One project, one track: Applied, Entrepreneurship or Thesis
  const track = TRACK_IDS.includes(body.track) ? body.track : (Array.isArray(body.tracks) ? body.tracks : []).find((t) => TRACK_IDS.includes(t));
  if (!track) return json({ error: "Choose a track: Applied, Entrepreneurship or Thesis." }, 400);
  const tracks = [track];
  const wait = await retryAfter(env, LIMITS.ideaChats, data.user.id);
  if (wait) return tooManyRequests(wait, "You've started a lot of idea chats today.");
  await recordAttempt(env, LIMITS.ideaChats, data.user.id);

  const profile = await loadProfile(env, data.user);
  const now = Date.now();
  const id = crypto.randomUUID();
  const brief = briefFromProfile(profile, tracks);
  await env.DB.prepare("INSERT INTO idea_chats (id, user_id, mode, tracks, title, status, brief, coverage, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'interview', ?, ?, ?, ?)")
    .bind(id, data.user.id, mode, JSON.stringify(tracks), mode === "have" ? "My idea" : "Finding an idea", JSON.stringify(brief), JSON.stringify(cleanCoverage({ track: 1 })), now, now).run();
  const chat = await loadChat(env, id, data.user.id);

  let opening;
  try {
    const turn = await coachTurn(env, ai, { chat, profile, messages: [], meta: { userId: data.user.id, chatId: id } });
    opening = await addMessage(env, id, "assistant", turn.reply, { quickReplies: turn.quickReplies, readiness: turn.readiness });
    await saveChat(env, id, { brief: turn.brief, coverage: turn.coverage });
  } catch {
    // The coach is unavailable: open with a fixed question so the student can still start
    const first = (data.user.name || "").split(/\s+/)[0];
    const interests = (profile.interests || []).slice(0, 4).join(", ");
    opening = await addMessage(env, id, "assistant",
      `Hi ${first}! ${interests ? `Your profile says you're into **${interests}**. Does that still stand, or is there something new on your mind?` : "What topics or problems have been on your mind lately?"}`,
      { quickReplies: ["Yes, that still stands", "I've got new interests", "I have a specific problem in mind"] });
  }
  const fresh = await loadChat(env, id, data.user.id);
  return json({ chat: publicChat(fresh), messages: [opening], ideas: [] }, 201);
}
