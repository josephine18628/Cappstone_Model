import { test } from "node:test";
import assert from "node:assert/strict";
import { runResearch, synthesise, fallbackPlan, Corpus, briefForPrompt, similarIdeas, hedge, humanise, humaniseIdea } from "../lib/ideas/agent.js";
import { fakeAi, fakeTools, paper } from "./helpers/fake-ai.js";
import { MODELS } from "../lib/ai.js";

const brief = { summary: "CS student into AI for education in Ghana", interests: ["AI", "education"], context: "Ashesi University, Ghana", skills: ["Python"], tracks: ["applied", "thesis"], constraints: { timeline_months: 7 } };
const profile = { name: "Ama Mensah", school: { name: "Ashesi University", country: "Ghana" } };

// Distinct vocabulary per idea, so the duplicate check treats them as different ideas
const WORDS = ["phonics", "storybook", "glossary", "fluency", "dashboard", "quiz", "audiobook", "spelling", "tutor", "library", "radio", "flashcard", "comic", "podcast", "letters", "debate", "journal", "poetry", "puzzle", "drama", "theatre", "museum", "garden", "market", "weather"];
let wordIndex = 0;
// Ideas the fake writer returns: cites the labels it was shown, plus one invented paper to be filtered out
function writer(options) {
  const track = options.meta.purpose.split(":")[1];
  const n = Number((options.messages[0].content.match(/Produce exactly (\d+) ideas/) || [])[1] || 1);
  const user = options.messages[1].content;
  const labels = [...new Set(user.match(/\[P\d+\]/g).map((l) => l.slice(1, -1)))];
  const avoid = (user.match(/Do NOT repeat these existing ideas: (.*)/) || [])[1] || "";
  const offset = avoid ? avoid.split(";").length + 100 : 0;
  return {
    ideas: Array.from({ length: n }, (_, i) => ({
      title: `${WORDS[wordIndex % WORDS.length]}${wordIndex} ${WORDS[(wordIndex + 5) % WORDS.length]}${wordIndex + offset} ${track}`, track, one_liner: `${WORDS[(wordIndex + 7) % WORDS.length]}x${wordIndex} ${WORDS[(wordIndex++ + 13) % WORDS.length]}y${wordIndex}`, gap: `Gap from ${labels[i % labels.length]}`, approach: "Do it",
      evidence: [{ paper: labels[i % labels.length], how: "supports" }, { paper: "P999", how: "invented" }],
      datasets: [{ id: "D1", why: "data" }], feasibility: 4, novelty_score: 3, steps: ["s1"], questions: ["q1"],
    })),
  };
}

const DISTINCT_GAPS = [
  "Teachers lack dashboards showing which pupils need reading help",
  "No pronunciation feedback tuned to Ghanaian English vowels",
  "Parents with low literacy cannot support homework reading",
  "Storybooks rarely feature Ghanaian names, places or foods",
  "Shared family phones make per-child progress tracking unreliable",
];

function handlers(extra = {}) {
  return {
    plan: () => ({ angles: [{ query: "twi speech recognition" }, { query: "offline tutoring ghana" }, { query: "low resource asr" }, { query: "llm tutors africa" }], dataset_queries: ["twi speech"], from_year: 2019 }),
    screen: (o) => ({ keep: [...o.messages[1].content.matchAll(/id=(\S+)/g)].slice(0, 6).map((m) => ({ id: m[1], relevance: 8 })) }),
    agent: (() => {
      let round = 0;
      return () => {
        round++;
        if (round === 1) return { toolCalls: [{ id: "t1", name: "search_papers", arguments: '{"query":"twi asr classroom"}' }, { id: "t2", name: "record_gap", arguments: JSON.stringify({ statement: "No ASR for code-switched classroom speech", type: "open_problem", evidence: ["P1", "P404"] }) }] };
        if (round === 2) return { toolCalls: [{ id: "t3", name: "read_paper", arguments: '{"paper_id":"P2"}' }, ...DISTINCT_GAPS.map((statement, i) => ({ id: `g${i}`, name: "record_gap", arguments: JSON.stringify({ statement, type: "limitation", evidence: [`P${i + 1}`] }) }))] };
        return { toolCalls: [{ id: "t9", name: "finish", arguments: "{}" }] };
      };
    })(),
    ideas: writer,
    present: () => ({ reply: "I searched and read a lot; here are your ideas. Which excites you?", quick_replies: ["The first one"] }),
    ...extra,
  };
}

test("runResearch plans, searches, reads, finds gaps and returns 10 grounded ideas", async () => {
  const ai = fakeAi(handlers());
  const tools = fakeTools();
  const events = [];
  const out = await runResearch({ env: {}, ai, tools, brief, profile, tracks: ["applied", "thesis"], emit: (e) => events.push(e) });

  assert.equal(out.ideas.length, 10);
  assert.deepEqual([...new Set(out.ideas.map((i) => i.track))], ["applied", "thesis"]);
  assert.equal(out.ideas.filter((i) => i.track === "applied").length, 5);
  for (const idea of out.ideas) {
    assert.ok(idea.evidence.length >= 1);
    assert.ok(idea.evidence.every((e) => e.id && e.id.startsWith("doi:")), "evidence carries real paper ids");
    assert.ok(!idea.evidence.some((e) => e.paper === "P999"), "invented citation removed");
    assert.equal(idea.datasets[0].title.startsWith("Dataset for"), true);
  }
  // The agent's gap with an unknown paper kept only the known evidence
  assert.deepEqual(out.corpus.gaps[0].evidence, ["P1"]);
  assert.equal(out.corpus.gaps.length, 6);
  // Searched every planned angle plus the agent's novelty check, read the screened papers
  assert.equal(tools.log.filter((l) => l[0] === "search").length, 5);
  assert.ok(tools.log.filter((l) => l[0] === "read").length >= 6);
  assert.equal(out.corpus.stats.read >= 6, true);
  // Progress was reported for every stage, in order
  const steps = events.filter((e) => e.type === "step").map((e) => e.step);
  assert.deepEqual(steps, ["plan", "search", "screen", "read", "gaps", "ideas", "done"]);
  assert.ok(events.some((e) => e.type === "log" && /Novelty check/.test(e.text)));
  assert.match(out.presentation.reply, /Which excites you/);
  // Live activity names what the agent is doing right now: queries, paper titles, the gap being written up
  const activity = events.filter((e) => e.type === "activity");
  for (const kind of ["search", "screen", "read", "check", "write"]) assert.ok(activity.some((e) => e.kind === kind), kind);
  const titles = new Set(Object.values(out.corpus.papers).map((p) => p.title));
  assert.ok(activity.filter((e) => e.kind === "read").every((e) => titles.has(e.text)), "reads are named by paper title");
  // "Found N papers" counts every distinct paper, novelty checks included, so it's never below the list
  const papers = out.corpus.summary(out.ideas);
  assert.ok(out.corpus.stats.found >= papers.length);
  assert.ok(papers[0].cited > 0, "the papers behind the ideas come first");
  assert.ok(papers.every((p, i) => i === 0 || p.cited <= papers[i - 1].cited));
  assert.ok(papers.some((p) => p.read && p.source));
});

test("runResearch recovers when the planner, screener, reader and presenter fail", async () => {
  const ai = fakeAi(handlers({ plan: () => new Error("down"), screen: () => new Error("down"), present: () => new Error("down"), gaps: () => ({ gaps: [{ statement: "Extracted gap", type: "limitation", evidence: ["P1"] }] }), agent: () => new Error("down") }));
  const out = await runResearch({ env: {}, ai, tools: fakeTools({ failRead: true }), brief, profile, tracks: ["thesis"] });
  assert.equal(out.ideas.length, 10);
  assert.ok(out.ideas.every((i) => i.track === "thesis"));
  assert.equal(out.corpus.gaps[0].statement, "Extracted gap", "deep model extracted gaps when the agent failed");
  assert.match(out.presentation.reply, /Which one would you still be excited about/);
});

test("runResearch explains when no papers are found", async () => {
  const ai = fakeAi(handlers());
  await assert.rejects(runResearch({ env: {}, ai, tools: { ...fakeTools(), searchPapers: async () => [] }, brief, profile, tracks: [] }), /didn't return anything/);
});

test("synthesise writes one idea per call in parallel, each on its own gap, with spares for dropped ones", async () => {
  let call = 0;
  // The first writer cites a paper that doesn't exist, so its idea is dropped and replaced
  const ai = fakeAi({ ideas: (o) => (++call === 1 ? { ideas: [{ title: "Ungrounded", track: "applied", one_liner: "x", gap: "y", evidence: [{ paper: "P77" }] }] } : writer(o)) });
  const corpus = new Corpus();
  [1, 2, 3].forEach((n) => corpus.addPaper(paper(n)));
  corpus.gaps = [{ statement: "g1", evidence: ["P1"] }, { statement: "g2", evidence: ["P2"] }];
  const events = [];
  const ideas = await synthesise({ env: {}, ai, corpus, studentBrief: "{}", quota: { applied: 4 }, meta: {}, emit: (e) => events.push(e) });
  assert.equal(ideas.length, 4);
  assert.ok(!ideas.some((i) => i.title === "Ungrounded"));
  assert.equal(call, 6, "4 writers + 2 spares in one parallel round; no second round needed");
  assert.match(ai.calls[0].options.messages[1].content, /YOUR GAP[^\n]*\n\[undefined\] g1|YOUR GAP[\s\S]*g1/);
  assert.match(ai.calls[1].options.messages[1].content, /YOUR GAP[\s\S]*g2/);
  assert.doesNotMatch(ai.calls[0].options.messages[1].content.split("OTHER GAPS")[1], /g1 \(evidence/, "its own gap isn't repeated as background");
  assert.ok(events.some((e) => /dropped/.test(e.text)));
});

test("synthesise avoids earlier titles when writing more ideas", async () => {
  const ai = fakeAi({ ideas: writer });
  const corpus = new Corpus();
  corpus.addPaper(paper(1));
  const ideas = await synthesise({ env: {}, ai, corpus, studentBrief: "{}", quota: { thesis: 2 }, meta: {}, avoid: ["thesis idea 1 x", "thesis idea 2 y"] });
  assert.equal(ideas.length, 2);
  assert.ok(ideas.every((i) => !["thesis idea 1 x", "thesis idea 2 y"].includes(i.title)));
  assert.match(ai.calls[0].options.messages[1].content, /Do NOT repeat these existing ideas/);
});

test("Corpus labels papers once and survives a save/load round trip", () => {
  const c = new Corpus();
  assert.equal(c.addPaper(paper(1)), "P1");
  assert.equal(c.addPaper(paper(1)), "P1");
  assert.equal(c.addPaper(paper(2)), "P2");
  assert.equal(c.addDataset({ id: "zenodo:1", title: "D" }), "D1");
  const again = new Corpus(JSON.parse(JSON.stringify(c.toJSON())));
  assert.equal(again.addPaper(paper(2)), "P2");
  assert.equal(again.addPaper(paper(3)), "P3");
  assert.match(again.digest(["P1"]), /\[P1\] Paper 1/);
});

test("fallbackPlan builds searches from the brief alone", () => {
  const plan = fallbackPlan({ interests: ["AI tutoring"], problems_seen: ["pupils can't read Twi"], context: "Ashesi University, Ghana" });
  assert.ok(plan.angles.some((a) => a.query === "pupils can't read Twi"));
  assert.ok(plan.angles.some((a) => /Ghana$/.test(a.query)));
});

test("briefForPrompt includes the profile's school and programme", () => {
  const out = JSON.parse(briefForPrompt({ interests: ["AI"] }, { school: { name: "Ashesi University", country: "Ghana" }, programme: "CS" }));
  assert.equal(out.school, "Ashesi University");
  assert.equal(out.programme, "CS");
});

test("similarIdeas catches the same idea written twice, but not merely related ones", () => {
  const a = { title: "Culturally-Relevant Storybook Reader for Ghanaian Primary Pupils", one_liner: "An offline Android app that delivers Ghana-themed English storybooks and tracks reading performance." };
  const b = { title: "Culturally-Relevant Storybook Reader for Rural Ghana", one_liner: "A mobile app that bundles locally-created English storybooks with Ghanaian illustrations and tracks comprehension gains." };
  const c = { title: "Offline Gamified Reading Quest for Rural Classrooms", one_liner: "A story-based adventure game that turns reading practice into a collaborative offline quest." };
  const d = { title: "Bilingual Twi-English Glossing Assistant for Reading", one_liner: "An on-device app that shows instant Twi glosses for difficult English words while children read." };
  const e = { title: "On-Device Twi-English Glossing Assistant", one_liner: "A lightweight Android tool that shows line-by-line Twi glosses for English sentences to support bilingual learners." };
  assert.equal(similarIdeas(a, b), true);
  assert.equal(similarIdeas(d, e), true);
  assert.equal(similarIdeas(a, c), false);
  assert.equal(similarIdeas(c, d), false);
});

test("synthesise tops up on the fast model, two writers per missing idea, only when short", async () => {
  let call = 0;
  // First round: 3 writers + 2 spares; the first four cite an unknown paper, so only one idea survives
  const ai = fakeAi({ ideas: (o) => (++call <= 4 ? { ideas: [{ title: "Bad", track: "thesis", one_liner: "x", gap: "y", evidence: [{ paper: "P77" }] }] } : writer(o)) });
  const corpus = new Corpus();
  corpus.addPaper(paper(1));
  const ideas = await synthesise({ env: {}, ai, corpus, studentBrief: "{}", quota: { thesis: 3 }, meta: {} });
  assert.equal(ideas.length, 3);
  assert.equal(call, 9, "5 in the first round, then 2 writers for each of the 2 missing ideas");
  const topUps = ai.calls.slice(5);
  assert.ok(topUps.every((c) => c.options.model === MODELS.fallback), "top-ups use the fast model");
  assert.match(topUps[0].options.messages[0].content, /different angle/);
});

test("humanise gives two different papers by the same authors in the same year distinct references", () => {
  const corpus = new Corpus();
  corpus.addPaper(paper(1, { authors: ["Kofi Boateng", "B"], year: 2020 }));
  corpus.addPaper(paper(2, { authors: ["Ama Boateng", "C"], year: 2020 }));
  assert.equal(humanise("See P1 and P2.", corpus), "See Boateng et al. (2020a) and Boateng et al. (2020b).");
});

test("the gap hunter is told to wrap up and stops within its budget", async () => {
  let rounds = 0;
  let sawWrapUp = false;
  const ai = fakeAi(handlers({
    agent: (o) => {
      rounds++;
      if (o.messages.some((m) => m.role === "user" && /Time is nearly up/.test(m.content))) {
        sawWrapUp = true;
        return { toolCalls: [{ id: `r${rounds}`, name: "record_gap", arguments: JSON.stringify({ statement: `Late gap ${rounds}`, type: "limitation", evidence: ["P1", "P2"] }) }] };
      }
      return { toolCalls: [{ id: `s${rounds}`, name: "search_papers", arguments: JSON.stringify({ query: `endless search ${rounds}` }) }] };
    },
  }));
  const out = await runResearch({ env: {}, ai, tools: fakeTools(), brief, profile, tracks: ["applied"], agentBudget: { rounds: 3, wrapUpMs: 60000, stopMs: 60000 } });
  assert.equal(rounds, 3, "never more rounds than the budget");
  assert.ok(sawWrapUp, "the last round asks the agent to record its gaps");
  assert.ok(out.corpus.gaps.some((g) => /Late gap/.test(g.statement) && g.evidence.length === 2));
});

const wait = (ms, value, fail) => new Promise((resolve, reject) => setTimeout(() => (fail ? reject(new Error(value)) : resolve(value)), ms));

test("hedge: a fast primary wins and the backup never starts", async () => {
  let backupRan = false;
  assert.equal(await hedge(() => wait(5, "primary"), () => { backupRan = true; return wait(1, "backup"); }, 50), "primary");
  assert.equal(backupRan, false);
});

test("hedge: a slow primary is overtaken by the backup", async () => {
  assert.equal(await hedge(() => wait(200, "primary"), () => wait(5, "backup"), 20), "backup");
});

test("hedge: a failing primary starts the backup immediately", async () => {
  const t = Date.now();
  assert.equal(await hedge(() => wait(1, "boom", true), () => wait(1, "backup"), 10000), "backup");
  assert.ok(Date.now() - t < 1000);
});

test("hedge: rejects only when both fail", async () => {
  await assert.rejects(hedge(() => wait(1, "a", true), () => wait(1, "b", true), 10), /b/);
});

test("the gap hunter refuses a near-duplicate gap and says why", async () => {
  const replies = [];
  const ai = fakeAi(handlers({
    agent: (() => {
      let round = 0;
      return (o) => {
        round++;
        if (round === 1) return { toolCalls: [
          { id: "a", name: "record_gap", arguments: JSON.stringify({ statement: "No offline reading app exists for rural Ghanaian primary schools", type: "missing_tool", evidence: ["P1"] }) },
          { id: "b", name: "record_gap", arguments: JSON.stringify({ statement: "No offline mobile reading app exists for Ghanaian rural primary schools with shared phones", type: "missing_tool", evidence: ["P2"] }) },
          { id: "c", name: "record_gap", arguments: JSON.stringify({ statement: "Teachers lack dashboards showing which pupils need reading help", type: "missing_tool", evidence: ["P3"] }) },
        ] };
        replies.push(...o.messages.filter((m) => m.role === "tool").map((m) => m.content));
        return { toolCalls: [{ id: "f", name: "finish", arguments: "{}" }] };
      };
    })(),
  }));
  const out = await runResearch({ env: {}, ai, tools: fakeTools(), brief, profile, tracks: ["applied"] });
  const recorded = out.corpus.gaps.map((g) => g.statement);
  assert.ok(recorded.includes("Teachers lack dashboards showing which pupils need reading help"));
  assert.equal(recorded.filter((g) => /offline/.test(g)).length, 1, "the near-duplicate was refused");
  assert.ok(replies.some((r) => /too similar to gap 1/.test(r) && /genuinely different/.test(r)));
});

test("selectDistinct ignores shared context words but still catches real duplicates", async () => {
  const { selectDistinct } = await import("../lib/ideas/agent.js");
  const mk = (title, track = "applied") => ({ title, track, one_liner: title, feasibility: 4, novelty_score: 4 });
  const picked = selectDistinct([
    mk("Offline Metacognitive Reading Coach for Rural Ghanaian Primary Pupils"),
    mk("Offline Pronunciation Coach for Rural Ghanaian Primary Pupils"),
    mk("Offline Reading Fluency Assessment for Rural Ghanaian Primary Pupils"),
    mk("Offline Oral Reading Fluency Assessment for Rural Ghanaian Primary Pupils"),
    mk("Offline Teacher Dashboard for Rural Ghanaian Primary Reading"),
    mk("Offline Storybook Generator for Rural Ghanaian Primary Readers"),
  ], { applied: 10 });
  const titles = picked.map((i) => i.title);
  assert.ok(titles.includes("Offline Metacognitive Reading Coach for Rural Ghanaian Primary Pupils"));
  assert.ok(titles.includes("Offline Pronunciation Coach for Rural Ghanaian Primary Pupils"), "different coaches are different ideas");
  assert.ok(titles.includes("Offline Teacher Dashboard for Rural Ghanaian Primary Reading"));
  assert.equal(titles.filter((t) => /Fluency Assessment/.test(t)).length, 1, "two fluency assessments are one idea");
});

test("humanise turns the agent's labels into references a student can read", () => {
  const corpus = new Corpus();
  corpus.addPaper(paper(1, { authors: ["Miran Kim", "Lee"], year: 2023 }));
  corpus.addPaper(paper(2, { authors: ["Albina Sarymsakova"], year: 2025 }));
  corpus.addPaper(paper(3, { authors: [], title: "A very long untitled-author paper about speech", year: null }));
  corpus.addDataset({ id: "kaggle:x", title: "Ghana English-Twi Speech Corpus" });
  assert.equal(humanise("Fine-tune on D1 as P1 and [P2] did.", corpus), "Fine-tune on the “Ghana English-Twi Speech Corpus” dataset as Kim et al. (2023) and Sarymsakova (2025) did.");
  assert.equal(humanise("No study has examined this (G4, evidence P2).", corpus), "No study has examined this (Sarymsakova (2025)).");
  assert.equal(humanise("Gap G2: offline ASR fails (P3).", corpus), "Gap offline ASR fails (“A very long untitled-author paper about speech” (n.d.)).");
  assert.equal(humanise("Unknown P99 stays.", corpus), "Unknown P99 stays.");
  const idea = humaniseIdea({ title: "T", gap: "Shown by P1", evidence: [{ paper: "P1", label: "P1", how: "P1 measured it" }], track_details: { features: ["Uses D1"] } }, corpus);
  assert.equal(idea.gap, "Shown by Kim et al. (2023)");
  assert.equal(idea.evidence[0].paper, "P1", "ids used for grounding stay intact");
  assert.equal(idea.evidence[0].how, "Kim et al. (2023) measured it");
  assert.equal(idea.track_details.features[0], "Uses the “Ghana English-Twi Speech Corpus” dataset");
});
