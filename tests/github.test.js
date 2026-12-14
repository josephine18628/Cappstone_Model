import { test } from "node:test";
import assert from "node:assert/strict";
import { searchRepos, relevant, cleanQuery, GitHubError, githubToken, hasGitHubToken, queryTries } from "../lib/github.js";
import { validateIdeas } from "../lib/ideas/brief.js";
import { Corpus, checkBuiltBefore, humanise, synthUser, onTopic } from "../lib/ideas/agent.js";
import { planSystem, synthSystem, AGENT_TOOLS } from "../lib/ideas/prompts.js";
import { TOOLS } from "../lib/mcp/tools.js";
import { TOOL_FEATURE } from "../lib/mcp/server.js";

const item = (full_name, description, extra = {}) => ({ full_name, name: full_name.split("/")[1], owner: { login: full_name.split("/")[0] }, html_url: `https://github.com/${full_name}`, description, stargazers_count: 3, language: "Python", topics: [], pushed_at: "2025-03-01T00:00:00Z", ...extra });

function withGitHub(handler, fn) {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, init) => {
    asked.push({ url: String(url), headers: init.headers });
    return handler(new URL(url), init);
  };
  return fn(asked).finally(() => { globalThis.fetch = real; });
}
const ok = (items) => new Response(JSON.stringify({ total_count: items.length, items }), { status: 200 });

test("shortened queries keep the specific words, never only generic ones", () => {
  assert.deepEqual(queryTries("offline android mobile money sms inventory Ghana"), [
    "offline android mobile money sms inventory", "money sms inventory Ghana", "money sms inventory", "money sms",
  ]);
  assert.deepEqual(queryTries("offline android mobile app"), [], "nothing specific to search for");
  assert.deepEqual(queryTries("Twi speech recognition"), ["Twi speech recognition", "Twi speech"]);
});

test("the token is found whatever its capitalisation", () => {
  assert.equal(githubToken({ GITHUB_TOKEN: "a" }), "a");
  assert.equal(githubToken({ GitHub_TOKEN: "b" }), "b");
  assert.equal(githubToken({ github_token: "c", OTHER: "x" }), "c");
  assert.equal(githubToken({ GITHUB_TOKEN_OLD: "d" }), "");
  assert.equal(hasGitHubToken({ GitHub_TOKEN: "" }), false);
  assert.equal(hasGitHubToken(undefined), false);
});

test("loose GitHub matches are filtered out: 'twi' isn't Twilio", () => {
  const r = (name, description) => ({ name, description, topics: [] });
  assert.ok(relevant(r("twiASR", "Speech recognition API for Asante Twi"), "twi speech recognition"));
  assert.ok(!relevant(r("twilio-ivr-speech-bot", "IVR using Twilio speech recognition"), "twi speech recognition"));
  assert.ok(relevant(r("crop-disease-detector", "Detects plant disease"), "crop disease detection"), "longer words match their stem");
  assert.ok(!relevant(r("twic_close_reading", "TWiC: Topic Words in Context, a close reading tool"), "twi reading"), "an acronym like TWiC isn't the word Twi");
  assert.ok(relevant(r("GhanaNLP-asr", "NLP tools for Ghana"), "ghana nlp"), "camelCase still splits");
  assert.ok(!relevant(r("SRM-Twi-Speech-Recognition-Model", "Waveform implementation in path finding"), "twi speech recognition"), "a name the description doesn't back up");
  assert.equal(cleanQuery('An app for "crop disease" detection using AI'), "crop disease detection AI");
});

test("searches with the token, qualifiers and relevance; shortens when nothing matches", async () => withGitHub((url) => {
  const q = url.searchParams.get("q");
  if (q.startsWith("malaria diagnosis smartphone")) return ok([]);
  if (q.startsWith("malaria diagnosis")) return ok([item("a/malaria-diagnosis", "Malaria diagnosis from blood smear images")]);
  if (q.startsWith("ghana soccer")) return ok([item("f/GhanaSoccer", "Ghana soccer site", { stargazers_count: 0 }), item("g/ghana-soccer-stats", "Ghana soccer match statistics and player data scraper", { stargazers_count: 0 })]);
  return ok([item("x/twilio-bot", "Twilio speech recognition bot"), item("y/twiASR", "Twi speech recognition", { license: { spdx_id: "MIT" } })]);
}, async (asked) => {
  const found = await searchRepos("Twi speech recognition", { GITHUB_TOKEN: "github_pat_test" });
  assert.deepEqual(found.map((r) => r.id), ["y/twiASR"]);
  assert.equal(found[0].license, "MIT");
  assert.equal(asked[0].headers.Authorization, "Bearer github_pat_test");
  assert.equal(asked[0].headers["X-GitHub-Api-Version"], "2026-03-10");
  assert.match(new URL(asked[0].url).searchParams.get("q"), /in:name,description,topics fork:false archived:false$/);
  assert.deepEqual((await searchRepos("malaria diagnosis smartphone", {})).map((r) => r.id), ["a/malaria-diagnosis"]);
  assert.deepEqual((await searchRepos("ghana soccer", {})).map((r) => r.id), ["g/ghana-soccer-stats"], "a three-word, no-star placeholder is left out");
  assert.equal(asked.at(-1).headers.Authorization, undefined, "no token: anonymous");
}));

test("GitHub's limit becomes a clear error", async () => withGitHub(() => new Response("{}", { status: 403 }), async () => {
  await assert.rejects(searchRepos("anything else", {}), (e) => e instanceof GitHubError && e.status === 429 && /limit/.test(e.message));
}));

test("ideas: only repos the research found; per-idea check adds similar projects; labels read as project names", async () => {
  const [idea] = validateIdeas([{
    track: "applied", title: "Offline Twi tutor", one_liner: "x", gap: "y", evidence: [{ paper: "P1", how: "z" }],
    prior_work: [{ repo: "R1", relation: "builds_on", how: "Extends its acoustic model" }, { repo: "R9", relation: "similar" }, { repo: "R1" }],
    github_query: "Twi reading tutor",
  }], { paperIds: new Set(["P1"]), repoIds: new Set(["R1"]) });
  assert.deepEqual(idea.prior_work, [{ repo: "R1", relation: "builds_on", how: "Extends its acoustic model" }]);
  assert.equal(idea.github_query, "Twi reading tutor");

  const corpus = new Corpus();
  corpus.addRepo({ id: "y/twiASR", url: "https://github.com/y/twiASR", description: "Twi ASR", stars: 4, language: "Java" });
  assert.equal(humanise("Unlike R1, this works offline.", corpus), "Unlike the y/twiASR project on GitHub, this works offline.");
  assert.match(synthUser({ corpus, studentBrief: "", gaps: [], feedback: "", avoid: [], focus: null }), /PROJECTS ON GITHUB[^\n]*\nR1 y\/twiASR \(4 stars, Java/);
  assert.equal(JSON.parse(JSON.stringify(corpus)).repos.R1.id, "y/twiASR", "saved with the corpus");
  // Saved research is re-checked: a project kept by an older, looser filter is dropped when reused
  const saved = new Corpus({ repos: {
    R1: { label: "R1", id: "y/twiASR", description: "Twi speech recognition API", topics: [], foundBy: "Twi speech recognition" },
    R2: { label: "R2", id: "jarmoza/twic_close_reading", description: "TWiC Close Reading produces interactive HTML of topic-modeled texts", topics: [], foundBy: "Twi reading" },
    R3: { label: "R3", id: "old/no-query", description: "Saved before queries were kept", topics: [] },
  } });
  assert.deepEqual(Object.keys(saved.repos), ["R1", "R3"]);
  assert.equal(saved.addRepo({ id: "new/one", description: "x" }), "R4", "a new project never takes a used label");
  assert.equal(saved.repos.R3.id, "old/no-query");

  const ideas = [{ title: "Offline Twi tutor", github_query: "Twi reading tutor", prior_work: [{ repo: "R1", relation: "builds_on", how: "", id: "y/twiASR" }] }, { title: "Other", prior_work: [] }];
  const asked = [];
  const tools = { githubPerIdea: true, searchGithub: async (q) => { asked.push(q); return q === "Twi reading tutor" ? [{ id: "y/twiASR" }, { id: "z/twi-reader", url: "u", description: "d", stars: 1 }] : []; } };
  const log = [];
  await checkBuiltBefore({ ideas, tools, corpus, emit: (e) => log.push(e) });
  assert.deepEqual(asked, ["Twi reading tutor", "Other"]);
  assert.deepEqual(ideas[0].prior_work.map((w) => [w.id, w.relation]), [["y/twiASR", "builds_on"], ["z/twi-reader", "similar"]]);
  assert.match(log.at(-1).text, /1 of 2 ideas/);

  const without = [{ title: "t", prior_work: [] }];
  await checkBuiltBefore({ ideas: without, tools: { ...tools, githubPerIdea: false }, corpus });
  assert.deepEqual(without[0].prior_work, [], "no token: no per-idea searches");
});

test("GitHub queries must be about the student's topic (a copied example is dropped)", () => {
  const twi = "Student wants to help rural Ghanaian children read in Twi and English. Angles: low resource reading comprehension";
  assert.ok(onTopic("Twi reading tutor", twi));
  assert.ok(!onTopic("crop disease detection", twi));
  assert.ok(!onTopic("mobile money fraud detection", twi));
  assert.ok(onTopic("crop disease detection", "A farmer support app for crop diseases in Bono"), "the same query is fine for a student working on crops");
});

test("the planner, gap agent, writer and MCP all know about GitHub", () => {
  assert.match(planSystem({ tracks: ["applied"], feedback: "" }), /3 GitHub queries/);
  assert.ok(AGENT_TOOLS.some((t) => t.function.name === "search_github"));
  assert.match(synthSystem({ track: "applied", count: 1 }), /"prior_work"/);
  assert.ok(TOOLS.some((t) => t.name === "search_github"));
  assert.equal(TOOL_FEATURE.search_github, "research");
});
