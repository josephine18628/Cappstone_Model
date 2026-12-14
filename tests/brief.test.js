import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeBrief, EMPTY_BRIEF, cleanCoverage, readiness, briefFromProfile, rankPapers, validateIdeas, trackQuota, citation, TRACK_IDS } from "../lib/ideas/brief.js";

test("mergeBrief unions lists, keeps what the student said, and ignores junk", () => {
  const a = mergeBrief(EMPTY_BRIEF, { interests: ["AI", "Education"], skills: ["Python"], summary: "Final-year CS student." });
  const b = mergeBrief(a, { interests: ["ai", "Health"], skills: [], constraints: { timeline_months: "7", team_size: 2, budget: "none" }, tracks: ["Applied", "nonsense"], bogus: "x" });
  assert.deepEqual(b.interests, ["AI", "Education", "Health"]);
  assert.deepEqual(b.skills, ["Python"]);
  assert.equal(b.constraints.timeline_months, 7);
  assert.equal(b.constraints.team_size, 2);
  assert.equal(b.constraints.budget, "none");
  assert.deepEqual(b.tracks, ["applied"]);
  assert.equal(b.summary, "Final-year CS student.");
  assert.equal(b.bogus, undefined);
});

test("mergeBrief rejects out-of-range numbers and limits sizes", () => {
  const b = mergeBrief(EMPTY_BRIEF, { constraints: { timeline_months: 400, team_size: -1 }, notes: Array.from({ length: 40 }, (_, i) => `note ${i}`), context: "x".repeat(5000) });
  assert.equal(b.constraints.timeline_months, null);
  assert.equal(b.constraints.team_size, null);
  assert.equal(b.notes.length, 20);
  assert.equal(b.context.length, 400);
});

test("mergeBrief records an existing idea field by field", () => {
  const b = mergeBrief(EMPTY_BRIEF, { existing_idea: { summary: "Twi tutor app", problem: "Kids struggle to read" } });
  const c = mergeBrief(b, { existing_idea: { users: "Primary pupils" } });
  assert.deepEqual(c.existing_idea, { summary: "Twi tutor app", problem: "Kids struggle to read", users: "Primary pupils" });
});

test("readiness needs the essentials, enough coverage and a few turns", () => {
  const thin = cleanCoverage({ interests: 2 });
  assert.equal(readiness(thin, 5).ready, false);
  const good = cleanCoverage({ interests: 2, domain: 2, skills: 1, constraints: 1, motivation: 1, track: 2, goals: 1 });
  assert.equal(readiness(good, 1).ready, false, "too early");
  assert.equal(readiness(good, 4).ready, true);
  assert.equal(readiness(good, 4).score, 63);
  assert.deepEqual(cleanCoverage({ interests: "2", domain: 7, skills: -1 }).interests, 2);
});

test("briefFromProfile seeds interests, context, experience and goals", () => {
  const b = briefFromProfile({ interests: ["AI & machine learning"], school: { name: "Ashesi University", country: "Ghana" }, programme: "B.Sc. Computer Science", level: "Final year", goals: ["papers", "diagrams"] }, ["thesis"]);
  assert.deepEqual(b.interests, ["AI & machine learning"]);
  assert.equal(b.context, "Ashesi University, Ghana");
  assert.equal(b.experience, "Final year, B.Sc. Computer Science");
  assert.deepEqual(b.tracks, ["thesis"]);
  assert.deepEqual(b.goals, ["find research papers", "make diagrams"]);
  assert.deepEqual(briefFromProfile(null, []).interests, []);
});

test("rankPapers merges duplicates across queries and rewards agreement and relevance", () => {
  const p = (id, title, extra = {}) => ({ id, title, abstract: `${title} abstract`, year: 2023, sourceLabels: ["OpenAlex"], ...extra });
  const ranked = rankPapers([
    { query: "twi speech recognition", results: [p("a", "Twi speech recognition corpus"), p("b", "Unrelated cooking robots")] },
    { query: "low resource asr ghana", results: [p("a2", "TWI Speech Recognition Corpus", { id: "a2" }), p("c", "Ghana low resource ASR study")] },
  ], { now: 2026 });
  assert.equal(ranked[0].title, "Twi speech recognition corpus", "found by both angles");
  assert.deepEqual(ranked[0].queries, ["twi speech recognition", "low resource asr ghana"]);
  assert.equal(ranked.length, 3, "same title counted once");
  assert.equal(ranked[ranked.length - 1].title, "Unrelated cooking robots");
});

const papers = new Set(["P1", "P2", "P3"]);
const goodIdea = (extra = {}) => ({ title: "Offline Twi tutor", track: "applied", one_liner: "A tutor that works offline.", gap: "No offline Twi tutors [P1].", evidence: [{ paper: "P1", how: "corpus" }, { paper: "P9", how: "invented" }], feasibility: 9, novelty_score: 0, steps: ["a", "b"], ...extra });

test("validateIdeas keeps grounded ideas and drops invented citations", () => {
  const [idea] = validateIdeas([goodIdea()], { paperIds: papers });
  assert.deepEqual(idea.evidence, [{ paper: "P1", how: "corpus" }]);
  assert.equal(idea.feasibility, 5);
  assert.equal(idea.novelty_score, 1);
  assert.deepEqual(idea.steps, ["a", "b"]);
});

test("validateIdeas rejects ungrounded, incomplete, off-track and duplicate ideas", () => {
  const out = validateIdeas([
    goodIdea({ evidence: [{ paper: "P99" }] }),
    goodIdea({ title: "", one_liner: "x" }),
    goodIdea({ title: "Market app", track: "entrepreneurship" }),
    goodIdea({ title: "First" }),
    goodIdea({ title: "first" }),
    goodIdea({ title: "Existing one" }),
  ], { paperIds: papers, tracks: ["applied"], existingTitles: ["Existing One"] });
  assert.deepEqual(out.map((i) => i.title), ["First"]);
});

test("validateIdeas normalises track names and keeps only known datasets and fields", () => {
  const [idea] = validateIdeas([goodIdea({ track: "Thesis (research)", datasets: [{ id: "D1", why: "speech" }, { id: "D7" }], track_details: { research_questions: ["RQ1", "RQ2"], method: "Survey", junk: "x" } })], { paperIds: papers, datasetIds: new Set(["D1"]) });
  assert.equal(idea.track, "thesis");
  assert.deepEqual(idea.datasets, [{ id: "D1", why: "speech" }]);
  assert.deepEqual(idea.track_details, { research_questions: ["RQ1", "RQ2"], method: "Survey" });
});

test("trackQuota splits ten ideas across the chosen tracks", () => {
  assert.deepEqual(trackQuota(["applied"]), { applied: 10 });
  assert.deepEqual(trackQuota(["applied", "thesis"]), { applied: 5, thesis: 5 });
  assert.deepEqual(trackQuota([]), { applied: 4, entrepreneurship: 3, thesis: 3 });
  assert.equal(Object.values(trackQuota(TRACK_IDS, 10)).reduce((a, b) => a + b), 10);
});

test("citation formats authors, year, venue and DOI", () => {
  assert.equal(citation({ authors: ["Ama Mensah", "Kofi Boateng", "Esi Owusu"], year: 2024, title: "Twi ASR", venue: "Interspeech", doi: "10.1/x" }), "Ama Mensah et al. (2024). Twi ASR. Interspeech. https://doi.org/10.1/x");
  assert.equal(citation({ authors: [{ name: "A" }, { name: "B" }], title: "T" }), "A & B (n.d.). T.");
  assert.equal(citation({ title: "T", url: "https://x" }), "Unknown author (n.d.). T. https://x");
});
