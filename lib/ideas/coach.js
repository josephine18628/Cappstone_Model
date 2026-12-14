// One turn of the Idea Coach: builds the conversation for the model, validates what comes back,
// merges what was learned into the brief and decides whether there's enough to search.
import { MODELS } from "../ai.js";
import { coachSystem, COACH_SCHEMA } from "./prompts.js";
import { mergeBrief, cleanCoverage, readiness } from "./brief.js";
import { historyForModel } from "./store.js";
import { hedge } from "./agent.js";

const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

export function cleanReplies(list) {
  const out = [];
  for (const r of Array.isArray(list) ? list : []) {
    const s = clip(r, 70).replace(/^["'\-•\d.)\s]+|["']$/g, "");
    if (s && !out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
  }
  return out.slice(0, 5);
}

export function cleanActions(list, ideaIds) {
  const out = [];
  for (const a of Array.isArray(list) ? list : []) {
    if (!a || typeof a !== "object") continue;
    if (a.type === "make_project" && ideaIds.has(a.idea_id)) out.push({ type: "make_project", ideaId: a.idea_id });
    else if (a.type === "more_ideas" || a.type === "new_search") out.push({ type: a.type });
  }
  return out.filter((a, i) => out.findIndex((b) => b.type === a.type && b.ideaId === a.ideaId) === i).slice(0, 3);
}

// Near-identical replies (models sometimes regenerate their previous message instead of answering)
const words = (s) => new Set(String(s || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean));
export function sameReply(a, b) {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return false;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both) >= 0.85;
}

// chat: the stored chat; messages: earlier messages (the new user message already included); ideas: latest ideas
export async function coachTurn(env, ai, { chat, profile, messages, ideas = [], meta = {} }) {
  const userTurns = messages.filter((m) => m.role === "user").length;
  const phase = chat.status === "ideas" || chat.status === "committed" ? "ideas" : "discovery";
  const system = coachSystem({
    name: profile.name, mode: chat.mode, tracks: chat.tracks, brief: chat.brief, coverage: chat.coverage, turns: userTurns, phase,
    ideas: ideas.slice(0, 12).map((i) => ({ id: i.id, track: i.track, title: i.title, one_liner: i.one_liner, gap: i.gap, feasibility: i.feasibility })),
  });
  const history = historyForModel(messages);
  // The very first turn has no user message yet: the coach opens the conversation
  const conversation = history.length ? history : [{ role: "user", content: chat.mode === "have" ? "Hi! I already have an idea I'd like help with." : "Hi! I'd like help finding a project idea." }];
  const request = {
    model: MODELS.fast,
    schema: COACH_SCHEMA,
    messages: [{ role: "system", content: system }, ...conversation],
    temperature: 0.7,
    maxTokens: 2200,
    validate: (v) => typeof v.reply === "string" && v.reply.trim().length > 5,
    meta: { ...meta, purpose: "coach" },
  };
  // A turn normally takes 2-6 s; if the fast model stalls, the fallback answers instead
  const out = await hedge(
    () => ai.chatJson(env, { ...request, fallbacks: [] }),
    () => ai.chatJson(env, { ...request, model: MODELS.fallback, fallbacks: [] }),
    12000,
  );
  let v = out.json;
  // Repeating its last message means it didn't answer the student: ask again once, saying so
  const lastCoach = [...messages].reverse().find((m) => m.role === "assistant");
  if (lastCoach && sameReply(v.reply, lastCoach.content)) {
    const again = { ...request, messages: [...request.messages, { role: "system", content: "Your draft reply repeated your previous message word for word. Respond to what the student just said: acknowledge it specifically and ask your NEXT question (never one you've already asked)." }], temperature: 0.8 };
    try {
      const retry = await ai.chatJson(env, { ...again, model: out.model === MODELS.fallback ? MODELS.fast : MODELS.fallback, fallbacks: [] });
      if (!sameReply(retry.json.reply, lastCoach.content)) v = retry.json;
    } catch {
      // keep the first answer
    }
  }
  const brief = mergeBrief(chat.brief, v.brief);
  // The student's chosen track always wins over the model's guess, and counts as known
  const coverage = cleanCoverage(v.coverage);
  if (chat.tracks && chat.tracks.length) {
    brief.tracks = chat.tracks.slice(0, 1);
    coverage.track = Math.max(coverage.track, 1);
  }
  const r = readiness(coverage, userTurns);
  return {
    reply: clip(v.reply, 1600) || "Tell me a little more?",
    quickReplies: cleanReplies(v.quick_replies),
    brief,
    coverage,
    readiness: r.score,
    ready: phase === "discovery" && (Boolean(v.ready) || r.ready),
    actions: phase === "ideas" ? cleanActions(v.actions, new Set(ideas.map((i) => i.id))) : [],
  };
}
