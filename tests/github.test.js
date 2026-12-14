import { test } from "node:test";
import assert from "node:assert/strict";
import { searchRepos, relevant, cleanQuery, GitHubError } from "../lib/github.js";
import { validateIdeas } from "../lib/ideas/brief.js";
import { Corpus, checkBuiltBefore, humanise, synthUser } from "../lib/ideas/agent.js";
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

test("loose GitHub matches are filtered out: 'twi' isn't Twilio", () => {
  const r = (name, description) => ({ name, description, topics: [] });
  assert.ok(relevant(r("twiASR", "Speech recognition API for Asante Twi"), "twi speech recognition"));
  assert.ok(!relevant(r("twilio-ivr-speech-bot", "IVR using Twilio speech recognition"), "twi speech recognition"));
  assert.ok(relevant(r("crop-disease-detector", "Detects plant disease"), "crop disease detection"), "longer words match their stem");
  assert.equal(cleanQuery('An app for "crop disease" detection using AI'), "crop disease detection AI");
});

test("searches with the token, qualifiers and relevance; shortens when nothing matches", async () => withGitHub((url) => {
  const q = url.searchParams.get("q");
  if (q.startsWith("malaria diagnosis smartphone")) return ok([]);
  if (q.startsWith("malaria diagnosis")) return ok([item("a/malaria-diagnosis", "Malaria diagnosis from blood smear images")]);
  return ok([item("x/twilio-bot", "Twilio speech recognition bot"), item("y/twiASR", "Twi speech recognition", { license: { spdx_id: "MIT" } })]);
}, async (asked) => {
  const found = await searchRepos("Twi speech recognition", { GITHUB_TOKEN: "github_pat_test" });
  assert.deepEqual(found.map((r) => r.id), ["y/twiASR"]);
  assert.equal(found[0].license, "MIT");
  assert.equal(asked[0].headers.Authorization, "Bearer github_pat_test");
  assert.equal(asked[0].headers["X-GitHub-Api-Version"], "2026-03-10");
  assert.match(new URL(asked[0].url).searchParams.get("q"), /in:name,description,topics fork:false archived:false$/);
  assert.deepEqual((await searchRepos("malaria diagnosis smartphone", {})).map((r) => r.id), ["a/malaria-diagnosis"]);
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

test("the planner, gap agent, writer and MCP all know about GitHub", () => {
  assert.match(planSystem({ tracks: ["applied"], feedback: "" }), /3 GitHub queries/);
  assert.ok(AGENT_TOOLS.some((t) => t.function.name === "search_github"));
  assert.match(synthSystem({ track: "applied", count: 1 }), /"prior_work"/);
  assert.ok(TOOLS.some((t) => t.name === "search_github"));
  assert.equal(TOOL_FEATURE.search_github, "research");
});
