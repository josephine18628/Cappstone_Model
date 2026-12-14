// Runs the idea agent and streams its progress (Server-Sent Events).
// { kind: "search" } searches the literature from the brief; { kind: "more", feedback } writes a new set of
// ideas from the research already done, steered by the student's feedback (no new searching).
import { json, readJson } from "../../../../lib/auth.js";
import * as ai from "../../../../lib/ai.js";
import { LIMITS, retryAfter, recordAttempt, tooManyRequests } from "../../../../lib/ratelimit.js";
import { trackQuota, TRACK_IDS } from "../../../../lib/ideas/brief.js";
import { runResearch, synthesise, briefForPrompt, Corpus, humanise, checkBuiltBefore } from "../../../../lib/ideas/agent.js";
import { realTools } from "../../../../lib/ideas/tools.js";
import { presentSystem } from "../../../../lib/ideas/prompts.js";
import { loadChat, loadProfile, listIdeas, saveIdeas, addMessage, saveChat, publicChat } from "../../../../lib/ideas/store.js";

export async function onRequestPost({ request, env, data, params, waitUntil }) {
  const chat = await loadChat(env, params.id, data.user.id);
  if (!chat) return json({ error: "Chat not found." }, 404);
  if (chat.status === "researching" && Date.now() - (chat.researchStartedAt || 0) < 6 * 60 * 1000) return json({ error: "A search is already running for this chat." }, 409);
  const body = (await readJson(request)) || {};
  const kind = body.kind === "more" ? "more" : "search";
  const feedback = typeof body.feedback === "string" ? body.feedback.trim().slice(0, 1500) : "";
  if (kind === "more" && !chat.corpus) return json({ error: "Run a search first." }, 400);
  if (kind === "search") {
    const wait = await retryAfter(env, LIMITS.ideaResearch, data.user.id);
    if (wait) return tooManyRequests(wait, "You've run a lot of idea searches today.");
    await recordAttempt(env, LIMITS.ideaResearch, data.user.id);
  }

  const previousStatus = chat.status;
  await saveChat(env, chat.id, { status: "researching", researchStartedAt: Date.now(), researchError: null });
  const profile = await loadProfile(env, data.user);
  const meta = { userId: data.user.id, chatId: chat.id };
  // One track per project (older chats may list several: the first one counts)
  const tracks = (chat.tracks.length ? chat.tracks : (chat.brief.tracks || []).filter((t) => TRACK_IDS.includes(t))).slice(0, 1);

  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  let open = true;
  const send = (event) => {
    if (!open) return;
    writer.write(encoder.encode(`data: ${JSON.stringify(event)}\n\n`)).catch(() => { open = false; });
  };
  const log = [];
  const emit = (event) => {
    if (event.type === "step" || event.type === "log") log.push({ type: event.type, icon: event.icon, step: event.step, text: event.text || event.label });
    send(event);
  };
  // Keep proxies from closing a quiet connection during long model calls
  const heartbeat = setInterval(() => send({ type: "ping" }), 15000);

  const work = (async () => {
    try {
      let result;
      if (kind === "search") {
        result = await runResearch({ env, ai, tools: realTools(env, meta), brief: chat.brief, profile: { ...profile, name: data.user.name }, tracks, emit, meta, feedback });
      } else {
        const corpus = new Corpus(chat.corpus);
        const previous = await listIdeas(env, chat.id);
        emit({ type: "step", step: "ideas", label: "Writing new ideas from the same research, using your feedback" });
        const ideas = await synthesise({ env, ai, corpus, studentBrief: briefForPrompt(chat.brief, profile), quota: trackQuota(tracks.length ? tracks : TRACK_IDS, 10), meta, feedback, avoid: previous.map((i) => i.title), emit });
        if (!ideas.length) throw new Error("Couldn't write new grounded ideas this time. Try a new search instead.");
        // Projects already built, for these ideas too (the research behind them may predate GitHub search)
        await checkBuiltBefore({ ideas, tools: realTools(env, meta), corpus, emit });
        let presentation;
        try {
          presentation = (await ai.chatJson(env, {
            model: ai.MODELS.fast,
            messages: [{ role: "system", content: presentSystem({ name: data.user.name }) }, { role: "user", content: `New ideas written from the same ${Object.keys(corpus.papers).length} papers, steered by the student's feedback: ${feedback || "(none)"}\n${ideas.map((i) => `- [${i.track}] ${i.title}: ${i.one_liner}`).join("\n")}` }],
            maxTokens: 700,
            validate: (v) => typeof v.reply === "string",
            meta: { ...meta, purpose: "present" },
          })).json;
        } catch {
          presentation = { reply: "Here's a fresh set, steered by what you told me. Which of these pulls at you most?", quick_replies: ["Tell me about the first one", "Still not quite right"] };
        }
        result = { corpus, ideas, presentation };
      }

      const { batch, ids } = await saveIdeas(env, { id: chat.id, userId: data.user.id }, result.ideas);
      const stats = result.corpus.stats;
      const summary = kind === "search"
        ? `Searched ${stats.searches} angles, found ${stats.found} papers, read ${stats.read} closely and recorded ${result.corpus.gaps.length} gaps`
        : `Wrote ${result.ideas.length} new ideas from the same research`;
      const gaps = result.corpus.gaps.map((g) => ({ ...g, statement: humanise(g.statement, result.corpus), quote: humanise(g.quote, result.corpus) }));
      const papers = result.corpus.summary(result.ideas);
      const researchMessage = await addMessage(env, chat.id, "research", summary, { kind, batch, stats, gaps, papers, log, feedback, ms: result.ms || null });
      const reply = await addMessage(env, chat.id, "assistant", String(result.presentation.reply || "").slice(0, 1600), {
        quickReplies: (result.presentation.quick_replies || []).map((q) => String(q).slice(0, 70)).slice(0, 4),
        batch,
      });
      await saveChat(env, chat.id, { status: previousStatus === "committed" ? "committed" : "ideas", corpus: result.corpus.toJSON(), researchError: null });
      const ideas = await listIdeas(env, chat.id);
      const fresh = await loadChat(env, chat.id, data.user.id);
      send({ type: "done", chat: publicChat(fresh), messages: [researchMessage, reply], ideas, batch, ideaIds: ids });
    } catch (err) {
      const message = err && err.message ? err.message : "The search didn't finish.";
      await saveChat(env, chat.id, { status: previousStatus === "researching" ? "interview" : previousStatus, researchError: message }).catch(() => {});
      send({ type: "error", error: message });
    } finally {
      clearInterval(heartbeat);
      open = false;
      await writer.close().catch(() => {});
    }
  })();
  if (waitUntil) waitUntil(work);

  return new Response(readable, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
}
