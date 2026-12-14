import { test } from "node:test";
import assert from "node:assert/strict";
import { coachTurn, cleanReplies, cleanActions, sameReply } from "../lib/ideas/coach.js";
import { coachSystem } from "../lib/ideas/prompts.js";
import { briefFromProfile, cleanCoverage } from "../lib/ideas/brief.js";
import { fakeAi } from "./helpers/fake-ai.js";

const profile = { name: "Ama Mensah", interests: ["AI"], school: { name: "Ashesi University", country: "Ghana" } };
const chat = (extra = {}) => ({ id: "c1", mode: "find", tracks: ["applied"], status: "interview", brief: briefFromProfile(profile, ["applied"]), coverage: cleanCoverage({}), ...extra });

test("the first turn greets by first name and confirms the profile", async () => {
  const ai = fakeAi({ coach: (o) => {
    assert.match(o.messages[0].content, /FIRST message: greet Ama/);
    assert.match(o.messages[0].content, /Ashesi University/);
    assert.equal(o.messages[1].role, "user", "a synthetic opener is supplied");
    return { reply: "Hi Ama! Your profile says AI. Still true?", quick_replies: ["Yes", "Yes", "- I have new ones", "x".repeat(200)], brief: { interests: ["AI"] }, coverage: { interests: 1 }, ready: false };
  } });
  const turn = await coachTurn({}, ai, { chat: chat(), profile, messages: [] });
  assert.match(turn.reply, /Hi Ama/);
  assert.deepEqual(turn.quickReplies.slice(0, 2), ["Yes", "I have new ones"]);
  assert.equal(turn.quickReplies[2].length, 70);
  assert.equal(turn.ready, false);
});

test("a turn merges what was learned, keeps the chosen tracks and decides readiness", async () => {
  const messages = ["I love AI", "Rural schools", "Python and React", "7 months, team of 2"].map((content, i) => ({ id: i, role: "user", content }));
  const ai = fakeAi({ coach: () => ({ reply: "Great. Ready to search?", quick_replies: ["Find ideas"], brief: { skills: ["Python", "React"], tracks: ["thesis"], constraints: { timeline_months: 7, team_size: 2 }, domains: ["rural schools"] }, coverage: { interests: 2, domain: 2, skills: 2, constraints: 2, motivation: 1, track: 2 }, ready: false }) });
  const turn = await coachTurn({}, ai, { chat: chat(), profile, messages });
  assert.deepEqual(turn.brief.tracks, ["applied"], "the student's own track choice wins");
  assert.deepEqual(turn.brief.skills, ["Python", "React"]);
  assert.equal(turn.brief.constraints.timeline_months, 7);
  assert.equal(turn.ready, true, "readiness computed from coverage even when the model says false");
});

test("in the ideas phase the coach sees the ideas and can suggest actions", async () => {
  const ideas = [{ id: "i1", track: "applied", title: "Offline tutor", one_liner: "x", gap: "y", feasibility: 4 }];
  const ai = fakeAi({ coach: (o) => {
    assert.match(o.messages[0].content, /PHASE: CHOOSING/);
    assert.match(o.messages[0].content, /i1 \[applied\] Offline tutor/);
    return { reply: "Sounds like the tutor fits you.", quick_replies: [], brief: {}, coverage: {}, ready: true, actions: [{ type: "make_project", idea_id: "i1" }, { type: "make_project", idea_id: "nope" }, { type: "more_ideas" }, { type: "hack" }] };
  } });
  const turn = await coachTurn({}, ai, { chat: chat({ status: "ideas" }), profile, messages: [{ role: "user", content: "I like the tutor" }], ideas });
  assert.equal(turn.ready, false, "never 'ready to search' while choosing");
  assert.deepEqual(turn.actions, [{ type: "make_project", ideaId: "i1" }, { type: "more_ideas" }]);
});

test("coachSystem bans generic questions and describes all tracks when none chosen", () => {
  const s = coachSystem({ name: "Kofi Boateng", mode: "have", tracks: [], brief: {}, coverage: {}, turns: 2, phase: "discovery" });
  assert.match(s, /Banned: "What are your interests\?"/);
  assert.match(s, /Kofi already has an idea/);
  assert.match(s, /Applied: Design and build/);
  assert.match(s, /Entrepreneurship: Develop a venture/);
  assert.match(s, /Thesis: Answer a clear research question/);
  assert.doesNotMatch(s, /FIRST message/);
});

test("cleanReplies and cleanActions sanitise model output", () => {
  assert.deepEqual(cleanReplies(['"Quoted"', "1) Numbered", "", null, "Quoted"]), ["Quoted", "Numbered"]);
  assert.deepEqual(cleanActions([{ type: "new_search" }, { type: "new_search" }], new Set()), [{ type: "new_search" }]);
});

test("a coach that repeats its last message is asked again, so the student's answer gets a response", async () => {
  const previous = "I love that you're connecting your skills and your aunt's reality. What's the minimum feature set she needs?";
  const messages = [
    { id: 1, role: "assistant", content: previous },
    { id: 2, role: "user", content: "Matching MoMo payment SMS to customers, and who owes her at the end of the day." },
  ];
  let calls = 0;
  const ai = fakeAi({ coach: (o) => {
    calls++;
    if (calls === 1) return { reply: previous.replace("I love", "I love,"), brief: {}, coverage: {}, ready: false };
    assert.match(o.messages.at(-1).content, /repeated your previous message/);
    return { reply: "Matching SMS to customers is a sharp first feature. How does she record credit today?", brief: {}, coverage: {}, ready: false };
  } });
  const turn = await coachTurn({}, ai, { chat: chat(), profile, messages });
  assert.equal(calls, 2);
  assert.match(turn.reply, /How does she record credit today/);
  assert.ok(sameReply("Hello there, how are you?", "hello there how are you"));
  assert.ok(!sameReply("Hello there, how are you?", "What does she sell at Makola?"));
});
