// Kowari's idea research agent. Given the student's brief, it:
//   1. plans 9 search angles + 4 dataset searches            (fast model, JSON)
//   2. searches six scholarly sources for every angle         (tools)
//   3. ranks and screens the papers worth reading             (code + fast model)
//   4. reads them: abstract, conclusion, future work, limits  (tools)
//   5. hunts for gaps, checking each is still open            (fast model with tools: search/read/record)
//   6. writes 10 ideas for the chosen track, each citing papers  (deep model, one writer per gap, in parallel)
//      the papers behind it, and drops anything ungrounded
//   7. presents them in the chat                               (fast model)
// Every step reports progress through emit(), and every dependency is passed in so it can be tested.
import { MODELS, parseJson } from "../ai.js";
import { relevant as repoRelevant } from "../github.js";
import { rankPapers, validateIdeas, trackQuota, TRACK_IDS } from "./brief.js";
import { planSystem, PLAN_SCHEMA, screenSystem, AGENT_TOOLS, agentSystem, synthSystem, presentSystem } from "./prompts.js";

const SNIPPET = 420;
const short = (s, n = SNIPPET) => (s && s.length > n ? s.slice(0, n).replace(/\s+\S*$/, "") + "…" : s || "");

// Run `primary`; if it hasn't succeeded within delayMs (or fails), also run `backup`. First success wins.
// Workers AI latency varies a lot between calls, so this keeps each stage close to its typical time.
export function hedge(primary, backup, delayMs) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let pending = 0;
    let backupStarted = false;
    let lastError = null;
    let timer = null;
    const finish = (fn) => (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };
    const startBackup = () => {
      if (backupStarted || settled) return;
      backupStarted = true;
      clearTimeout(timer);
      attempt(backup);
    };
    const attempt = (fn) => {
      pending++;
      Promise.resolve().then(fn).then(finish(resolve), (err) => {
        lastError = err;
        pending--;
        if (!backupStarted) startBackup();
        else if (pending === 0) finish(reject)(lastError);
      });
    };
    timer = setTimeout(startBackup, delayMs);
    attempt(primary);
  });
}

// A JSON call to `model`, backed up by the fallback model if it's slow or fails
const hedgedJson = (ai, env, options, delayMs) => hedge(
  () => ai.chatJson(env, { ...options, fallbacks: [] }),
  () => ai.chatJson(env, { ...options, model: MODELS.fallback, fallbacks: [], thinking: false }),
  delayMs,
);

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

// What the student told us, compact enough for every prompt
export function briefForPrompt(brief, profile) {
  const b = brief || {};
  return JSON.stringify({
    summary: b.summary, interests: b.interests, motivation: b.motivation, problems_seen: b.problems_seen, domains: b.domains,
    target_users: b.target_users, context: b.context, tracks: b.tracks, skills: b.skills, experience: b.experience,
    constraints: b.constraints, goals: b.goals, avoid: b.avoid, existing_idea: b.existing_idea,
    school: profile?.school?.name, country: profile?.school?.country, programme: profile?.programme, level: profile?.level,
  });
}

// A plan built from the brief alone, if the planner model fails
export function fallbackPlan(brief) {
  const topics = [...(brief.existing_idea?.summary ? [brief.existing_idea.summary] : []), ...(brief.problems_seen || []), ...(brief.interests || []), ...(brief.domains || [])].slice(0, 6);
  const place = (brief.context || "").split(",").pop().trim();
  const angles = [];
  for (const t of topics) {
    angles.push({ query: t.split(/\s+/).slice(0, 6).join(" ") });
    if (place) angles.push({ query: `${t.split(/\s+/).slice(0, 4).join(" ")} ${place}` });
  }
  return { angles: angles.slice(0, 8), dataset_queries: topics.slice(0, 3), github_queries: topics.slice(0, 2).map((t) => t.split(/\s+/).slice(0, 4).join(" ")), from_year: new Date().getFullYear() - 6 };
}

export class Corpus {
  constructor(saved) {
    this.papers = saved?.papers || {}; // label -> paper
    this.byId = {};
    for (const [label, p] of Object.entries(this.papers)) this.byId[p.id] = label;
    this.datasets = saved?.datasets || {};
    this.datasetById = {};
    for (const [label, d] of Object.entries(this.datasets)) this.datasetById[d.id] = label;
    // label (R1…) -> GitHub repository. Research saved earlier is re-checked against the current relevance
    // filter (the query that found each project is kept), so a match since recognised as false isn't reused.
    this.repos = Object.fromEntries(Object.entries(saved?.repos || {}).filter(([, r]) => !r.foundBy || repoRelevant({ name: r.id.split("/")[1] || "", description: r.description || "", topics: r.topics || [] }, r.foundBy)));
    this.repoById = {};
    for (const [label, r] of Object.entries(this.repos)) this.repoById[r.id] = label;
    this.gaps = saved?.gaps || [];
    this.queries = saved?.queries || [];
    this.stats = saved?.stats || { searches: 0, found: 0, read: 0, fullText: 0 };
    this.seen = new Set(Object.values(this.papers).map((p) => p.id));
  }
  // Every distinct paper any search returned, including the novelty checks, for "found N papers"
  saw(papers) {
    for (const p of papers) if (p && p.id) this.seen.add(p.id);
    this.stats.found = Math.max(this.stats.found, this.seen.size);
  }
  addPaper(p) {
    if (this.byId[p.id]) return this.byId[p.id];
    const label = `P${Object.keys(this.papers).length + 1}`;
    this.papers[label] = {
      label, id: p.id, title: p.title, year: p.year || null, authors: (p.authors || []).slice(0, 8), venue: p.venue || "", doi: p.doi || "",
      url: p.url || "", abstract: short(p.abstract, 900), citations: p.citations ?? null, sourceLabels: p.sourceLabels || [], arxivId: p.arxivId || "", score: p.score ?? null,
    };
    this.byId[p.id] = label;
    return label;
  }
  addDataset(d) {
    if (this.datasetById[d.id]) return this.datasetById[d.id];
    const label = `D${Object.keys(this.datasets).length + 1}`;
    this.datasets[label] = { label, id: d.id, title: d.title, source: d.sourceLabel || d.source || "", description: short(d.description, 300), url: d.url || "", year: d.year || null, kind: "dataset", series: Boolean(d.hasSeries), unit: d.unit || "" };
    this.datasetById[d.id] = label;
    return label;
  }
  // A project someone already built, found on GitHub
  addRepo(r) {
    if (this.repoById[r.id]) return this.repoById[r.id];
    // Next free number (saved research may have gaps where projects were dropped)
    const label = `R${Object.keys(this.repos).reduce((n, l) => Math.max(n, Number(l.slice(1)) || 0), 0) + 1}`;
    this.repos[label] = { label, id: r.id, url: r.url, description: short(r.description, 240), stars: r.stars || 0, language: r.language || "", topics: (r.topics || []).slice(0, 5), license: r.license || "", pushedAt: r.pushedAt || "", foundBy: r.foundBy || "" };
    this.repoById[r.id] = label;
    return label;
  }
  digest(labels, { withInsights = true } = {}) {
    return labels.map((l) => {
      const p = this.papers[l];
      if (!p) return "";
      const parts = [`[${l}] ${p.title} (${p.year || "n.d."}${p.venue ? `, ${p.venue}` : ""})`, `Abstract: ${short(p.abstract, 600)}`];
      if (withInsights && p.insights) {
        if (p.insights.conclusion) parts.push(`Conclusion: ${short(p.insights.conclusion, 600)}`);
        if (p.insights.futureWork) parts.push(`Future work: ${short(p.insights.futureWork, 600)}`);
        if (p.insights.limitations) parts.push(`Limitations: ${short(p.insights.limitations, 500)}`);
      }
      return parts.join("\n");
    }).filter(Boolean).join("\n\n");
  }
  toJSON() {
    return { papers: this.papers, datasets: this.datasets, repos: this.repos, gaps: this.gaps, queries: this.queries, stats: this.stats };
  }
  // Every paper the agent found, for the "Papers" list under the results: the ones behind the ideas
  // first, then the ones it read closely, then the rest by relevance
  summary(ideas = []) {
    const cited = new Map();
    for (const idea of ideas) for (const e of idea.evidence || []) cited.set(e.id, (cited.get(e.id) || 0) + 1);
    return Object.values(this.papers)
      .map((p) => ({
        id: p.id, title: p.title, year: p.year, venue: p.venue,
        authors: (p.authors || []).slice(0, 3).map((a) => (typeof a === "string" ? a : a && a.name) || "").filter(Boolean),
        read: Boolean(p.insights), source: p.insights ? p.insights.source : null, cited: cited.get(p.id) || 0,
      }))
      .sort((a, b) => b.cited - a.cited || Number(b.read) - Number(a.read));
  }
}

const SEARCH_RESULT_LINE = (label, p) => `${label} (${p.year || "n.d."}) ${p.title}: ${short(p.abstract, 220)}`;

// ---------- the pipeline ----------

// A GitHub query must be about the student's topic: at least one of its words (4+ letters) appears in the
// brief or the search angles. Models sometimes copy the prompt's example instead; this drops those.
export function onTopic(query, topicText) {
  const text = ` ${String(topicText).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  return String(query).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4).some((w) => text.includes(` ${w.slice(0, Math.max(4, w.length - 2))}`));
}

export async function runResearch({ env, ai, tools, brief, profile, tracks, emit: report = () => {}, meta = {}, feedback = "", deadlineMs = 170000, agentBudget = AGENT_BUDGET }) {
  const started = Date.now();
  // Every event carries the time since the start, for the progress view and for tuning
  const emit = (event) => report({ ...event, t: Date.now() - started });
  const late = (reserve) => Date.now() - started > deadlineMs - reserve;
  const scope = tracks && tracks.length ? tracks.filter((t) => TRACK_IDS.includes(t)) : TRACK_IDS;
  const corpus = new Corpus();
  const studentBrief = briefForPrompt(brief, profile);

  // 1. Plan
  emit({ type: "step", step: "plan", label: "Planning the search" });
  let plan;
  try {
    const out = await hedgedJson(ai, env, {
      model: MODELS.fast,
      schema: PLAN_SCHEMA,
      messages: [{ role: "system", content: planSystem({ tracks: scope, feedback }) }, { role: "user", content: `Student brief:\n${studentBrief}` }],
      temperature: 0.4,
      maxTokens: 1200,
      validate: (v) => Array.isArray(v.angles) && v.angles.filter((a) => a && a.query).length >= 3,
      meta: { ...meta, purpose: "plan" },
    }, 10000);
    plan = out.json;
  } catch {
    plan = fallbackPlan(brief);
  }
  const angles = plan.angles.map((a) => ({ query: String(a.query || "").replace(/["']/g, "").trim().slice(0, 120), why: String(a.why || "").slice(0, 200) })).filter((a) => a.query).slice(0, 10);
  const fromYear = Number.isInteger(plan.from_year) && plan.from_year > 1990 ? plan.from_year : new Date().getFullYear() - 6;
  const datasetQueries = (plan.dataset_queries || []).map((q) => String(q).trim().slice(0, 80)).filter(Boolean).slice(0, 4);
  const topicText = `${studentBrief} ${angles.map((a) => a.query).join(" ")}`;
  const githubQueries = tools.searchGithub ? (plan.github_queries || []).map((q) => String(q).trim().slice(0, 80)).filter((q) => q && onTopic(q, topicText)).slice(0, 3) : [];
  corpus.queries = angles.map((a) => a.query);
  emit({ type: "plan", angles, datasets: datasetQueries, github: githubQueries, fromYear });

  // 2. Search every angle (and datasets alongside)
  emit({ type: "step", step: "search", label: `Searching ${angles.length} angles across six scholarly sources` });
  const datasetsPromise = pool(datasetQueries, 2, async (q) => {
    try {
      return await tools.searchDatasets(q);
    } catch {
      return [];
    }
  });
  // Projects people have already built, alongside
  const reposPromise = pool(githubQueries, 2, async (q) => {
    try {
      return await tools.searchGithub(q);
    } catch {
      return [];
    }
  });
  const groups = await pool(angles, 5, async (a) => {
    let results = [];
    emit({ type: "activity", kind: "search", text: a.query });
    try {
      results = await tools.searchPapers(a.query, fromYear);
    } catch {
      results = [];
    }
    corpus.stats.searches++;
    emit({ type: "log", icon: "search", text: `“${a.query}”: ${results.length} paper${results.length === 1 ? "" : "s"}` });
    return { query: a.query, results };
  });
  const ranked = rankPapers(groups);
  corpus.saw(ranked);
  if (!ranked.length) throw new Error("The paper sources didn't return anything for these topics. Try describing your interests a little differently.");

  // 3. Screen: the model picks which of the top candidates are worth reading closely
  const candidates = ranked.filter((p) => p.abstract).slice(0, 30);
  const pool30 = candidates.length >= 8 ? candidates : ranked.slice(0, 30);
  emit({ type: "step", step: "screen", label: `Screening the ${pool30.length} most relevant of ${ranked.length} papers` });
  emit({ type: "activity", kind: "screen", text: `Choosing which of ${pool30.length} papers to read closely` });
  let chosen = [];
  try {
    const out = await hedgedJson(ai, env, {
      model: MODELS.fast,
      messages: [
        { role: "system", content: screenSystem({ keep: 14 }) },
        { role: "user", content: `Student brief:\n${studentBrief}\n\nCandidates:\n${pool30.map((p) => `id=${p.id} | ${p.year || "n.d."} | ${p.title} | ${short(p.abstract, 350)}`).join("\n")}` },
      ],
      temperature: 0.2,
      maxTokens: 900,
      validate: (v) => Array.isArray(v.keep),
      meta: { ...meta, purpose: "screen" },
    }, 10000);
    const ids = new Set(pool30.map((p) => p.id));
    chosen = out.json.keep.map((k) => String(k && typeof k === "object" ? k.id : k).trim()).filter((id) => ids.has(id));
  } catch {
    chosen = [];
  }
  if (chosen.length < 8) for (const p of pool30) if (chosen.length < 14 && !chosen.includes(p.id)) chosen.push(p.id);
  const byId = Object.fromEntries(ranked.map((p) => [p.id, p]));
  const readLabels = chosen.slice(0, 14).map((id) => corpus.addPaper(byId[id]));
  // Keep a few more strong papers as background evidence (not read in full)
  for (const p of ranked.slice(0, 26)) corpus.addPaper(p);

  // 4. Read: conclusion, future work and limitations from the full text where it is open
  emit({ type: "step", step: "read", label: `Reading ${readLabels.length} papers: conclusions, future work and limitations` });
  await pool(readLabels, 8, async (label) => {
    const p = corpus.papers[label];
    if (late(100000)) return;
    emit({ type: "activity", kind: "read", text: p.title });
    try {
      const insights = await Promise.race([tools.readPaper(p.id), new Promise((r) => setTimeout(() => r(null), 18000))]);
      if (insights) {
        p.insights = { conclusion: short(insights.conclusion, 900), futureWork: short(insights.futureWork, 900), limitations: short(insights.limitations, 700), source: insights.fullTextSource || null };
        if (!p.abstract && insights.abstract) p.abstract = short(insights.abstract, 900);
        corpus.stats.read++;
        if (insights.fullTextSource) corpus.stats.fullText++;
        const found = [insights.futureWork && "future work", insights.limitations && "limitations", insights.conclusion && "conclusion"].filter(Boolean);
        emit({ type: "log", icon: "read", text: `${short(p.title, 90)}: ${found.length ? found.join(", ") : "abstract only"}` });
      }
    } catch {
      // unreadable: the abstract is still used
    }
  });

  const datasetLists = await datasetsPromise;
  for (const list of datasetLists) for (const d of (list || []).slice(0, 4)) corpus.addDataset(d);
  if (Object.keys(corpus.datasets).length) emit({ type: "log", icon: "data", text: `${Object.keys(corpus.datasets).length} open datasets found` });
  const repoLists = await reposPromise;
  for (const list of repoLists) for (const r of (list || []).slice(0, 4)) corpus.addRepo(r);
  if (Object.keys(corpus.repos).length) emit({ type: "log", icon: "code", text: `${Object.keys(corpus.repos).length} related projects found on GitHub` });

  // 5. Gap hunting: the agent records gaps, checking the promising ones are still open
  emit({ type: "step", step: "gaps", label: "Finding gaps and checking they're still open" });
  await huntGaps({ env, ai, tools, corpus, studentBrief, readLabels, fromYear, emit, meta, late, budget: agentBudget });
  if (corpus.gaps.length < 5) await extractGaps({ env, ai, corpus, studentBrief, readLabels, meta });
  emit({ type: "gaps", gaps: corpus.gaps.map((g) => ({ statement: humanise(g.statement, corpus), type: g.type, evidence: g.evidence })) });

  // 6. Ideas, one model call per track in parallel
  const quota = trackQuota(scope, 10);
  emit({ type: "step", step: "ideas", label: `Designing 10 ideas (${Object.entries(quota).map(([t, n]) => `${n} ${t}`).join(", ")})` });
  const ideas = await synthesise({ env, ai, corpus, studentBrief, quota, meta, feedback, emit });
  if (!ideas.length) throw new Error("The idea writer couldn't produce grounded ideas this time. Please try again.");
  await checkBuiltBefore({ ideas, tools, corpus, emit });

  // 7. Present
  let presentation = null;
  try {
    const out = await hedgedJson(ai, env, {
      model: MODELS.fast,
      messages: [
        { role: "system", content: presentSystem({ name: profile?.name }) },
        { role: "user", content: `Searched ${corpus.stats.searches} angles, found ${corpus.stats.found} papers, read ${corpus.stats.read} closely (${corpus.stats.fullText} in full text), recorded ${corpus.gaps.length} gaps, ${Object.keys(corpus.datasets).length} datasets.\nStudent brief:\n${studentBrief}\nIdeas (best first within each track):\n${ideas.map((i) => `- [${i.track}] ${i.title}: ${i.one_liner} (fit: ${i.fit})`).join("\n")}` },
      ],
      temperature: 0.6,
      maxTokens: 700,
      validate: (v) => typeof v.reply === "string" && v.reply.length > 20,
      meta: { ...meta, purpose: "present" },
    }, 10000);
    presentation = out.json;
  } catch {
    presentation = null;
  }
  if (!presentation) {
    presentation = {
      reply: `I searched ${corpus.stats.searches} angles, read ${corpus.stats.read} papers closely and found ${corpus.gaps.length} gaps. Here are ${ideas.length} ideas built on them. Which one would you still be excited about five months from now?`,
      quick_replies: ["Tell me more about the first one", "Show me different ideas", "I like a couple of these"],
    };
  }
  emit({ type: "step", step: "done", label: "Done" });
  return { corpus, ideas, presentation, ms: Date.now() - started };
}

// Budget: the agent explores for ~30 s, is then told to record what it has, and stops by ~45 s
export const AGENT_BUDGET = { rounds: 4, wrapUpMs: 18000, stopMs: 35000 };

async function huntGaps({ env, ai, tools, corpus, studentBrief, readLabels, fromYear, emit, meta, late, budget = AGENT_BUDGET }) {
  const maxCalls = 16;
  let calls = 0;
  const started = Date.now();
  let wrapping = false;
  const messages = [
    { role: "system", content: agentSystem({ maxCalls }) },
    { role: "user", content: `Student brief:\n${studentBrief}\n\nPapers read closely:\n${corpus.digest(readLabels)}\n\nOther relevant papers:\n${Object.keys(corpus.papers).filter((l) => !readLabels.includes(l)).map((l) => SEARCH_RESULT_LINE(l, corpus.papers[l])).join("\n")}` },
  ];
  for (let round = 0; round < budget.rounds && calls < maxCalls; round++) {
    if (late(65000) || Date.now() - started > budget.stopMs) break;
    // Near the end of the budget: stop exploring and write down the gaps found so far
    if (!wrapping && (Date.now() - started > budget.wrapUpMs || round === budget.rounds - 1)) {
      wrapping = true;
      messages.push({ role: "user", content: `Time is nearly up. Do not search any more: record every remaining gap you found now with record_gap (aim for at least ${Math.max(6, 12 - corpus.gaps.length)} more if the evidence supports them), then call finish.` });
    }
    let res;
    try {
      res = await ai.chat(env, { model: MODELS.fast, messages, tools: AGENT_TOOLS, temperature: 0.3, maxTokens: 2200, meta: { ...meta, purpose: "agent" } });
    } catch {
      break;
    }
    if (!res.toolCalls.length) break;
    messages.push({ role: "assistant", content: res.text || "", tool_calls: res.toolCalls.map((t) => ({ id: t.id, type: "function", function: { name: t.name, arguments: typeof t.arguments === "string" ? t.arguments : JSON.stringify(t.arguments || {}) } })) });
    // A round's tool calls run together (searches are the slow part); results go back in call order
    calls += res.toolCalls.length;
    const results = await Promise.all(res.toolCalls.map(async (call) => {
      const args = (typeof call.arguments === "string" ? parseJson(call.arguments) : call.arguments) || {};
      try {
        return await runTool(call.name, args, { tools, corpus, fromYear, emit });
      } catch (err) {
        return `Error: ${err.message || "tool failed"}`;
      }
    }));
    res.toolCalls.forEach((call, i) => messages.push({ role: "tool", tool_call_id: call.id, name: call.name, content: results[i] }));
    if (res.toolCalls.some((c) => c.name === "finish")) break;
  }
}

async function runTool(name, args, { tools, corpus, fromYear, emit }) {
  if (name === "search_papers") {
    const query = String(args.query || "").slice(0, 120);
    if (!query) return "Give a query.";
    emit({ type: "activity", kind: "check", text: query });
    const results = await tools.searchPapers(query, Number.isInteger(args.from_year) ? args.from_year : fromYear);
    corpus.stats.searches++;
    corpus.saw(results);
    emit({ type: "log", icon: "check", text: `Novelty check “${query}”: ${results.length} papers` });
    const lines = results.slice(0, 8).map((p) => SEARCH_RESULT_LINE(corpus.addPaper(p), p));
    return lines.length ? lines.join("\n") : "No papers found: this may be genuinely unexplored.";
  }
  if (name === "read_paper") {
    const label = String(args.paper_id || "").trim();
    const p = corpus.papers[label] || corpus.papers[corpus.byId[label]];
    if (!p) return "Unknown paper id. Use an id like P3.";
    if (!p.insights) {
      emit({ type: "activity", kind: "read", text: p.title });
      const insights = await Promise.race([tools.readPaper(p.id), new Promise((r) => setTimeout(() => r(null), 15000))]);
      if (insights) {
        p.insights = { conclusion: short(insights.conclusion, 900), futureWork: short(insights.futureWork, 900), limitations: short(insights.limitations, 700), source: insights.fullTextSource || null };
        corpus.stats.read++;
      }
    }
    return corpus.digest([p.label]) || "Nothing more is available for this paper.";
  }
  if (name === "search_datasets") {
    const results = await tools.searchDatasets(String(args.query || "").slice(0, 80));
    return results.slice(0, 6).map((d) => `${corpus.addDataset(d)} ${d.title} (${d.sourceLabel || d.source || ""})`).join("\n") || "No datasets found.";
  }
  if (name === "search_github") {
    if (!tools.searchGithub) return "GitHub search isn't available.";
    emit({ type: "activity", kind: "search", text: `GitHub: ${String(args.query || "").slice(0, 80)}` });
    const results = await tools.searchGithub(String(args.query || "").slice(0, 80));
    return results.slice(0, 5).map((r) => `${corpus.addRepo(r)} ${r.id} (${r.stars} stars${r.language ? `, ${r.language}` : ""}${r.pushedAt ? `, updated ${r.pushedAt.slice(0, 4)}` : ""}): ${short(r.description, 160)}`).join("\n") || "No projects found on GitHub for that. In practice this may still be open.";
  }
  if (name === "record_gap") {
    const evidence = (Array.isArray(args.evidence) ? args.evidence : String(args.evidence || "").split(/[,\s]+/)).map((e) => String(e).trim()).filter((e) => corpus.papers[e]);
    const statement = String(args.statement || "").trim().slice(0, 500);
    if (!statement || !evidence.length) return "Not recorded: give a statement and at least one paper id from the digest or your searches.";
    const context = contextWords([...corpus.gaps.map((g) => g.statement), statement], 0.4);
    const twin = corpus.gaps.findIndex((g) => g.statement.toLowerCase() === statement.toLowerCase() || overlapText(g.statement, statement, context) >= 0.6);
    if (twin > -1) return `Not recorded: too similar to gap ${twin + 1} ("${short(corpus.gaps[twin].statement, 100)}"). Record a genuinely different gap: another user group, method, data need, setting or barrier.`;
    corpus.gaps.push({ statement, type: String(args.type || "open_problem").slice(0, 40), evidence: [...new Set(evidence)].slice(0, 5), quote: String(args.quote || "").slice(0, 300), still_open: String(args.still_open || "").slice(0, 300) });
    emit({ type: "log", icon: "gap", text: `Gap: ${short(humanise(statement, corpus), 140)}` });
    return `Recorded gap ${corpus.gaps.length}.`;
  }
  if (name === "finish") return "Done.";
  return "Unknown tool.";
}

// If the agent recorded too few gaps, ask the deep model to extract them from the digest directly
async function extractGaps({ env, ai, corpus, studentBrief, readLabels, meta }) {
  try {
    const out = await ai.chatJson(env, {
      model: MODELS.deep,
      messages: [
        { role: "system", content: `From the papers below, list 10-12 specific research gaps or unmet needs a student project could address, each citing the paper labels (like P3) that show it. Never invent papers. Respond with ONLY JSON: {"gaps":[{"statement":"...","type":"open_problem|limitation|unexplored_context|missing_tool|missing_data|replication|adoption_barrier|market_need","evidence":["P1"],"quote":"..."}]}` },
        { role: "user", content: `Student brief:\n${studentBrief}\n\nPapers:\n${corpus.digest(readLabels.length ? readLabels : Object.keys(corpus.papers).slice(0, 14))}` },
      ],
      temperature: 0.4,
      maxTokens: 3000,
      validate: (v) => Array.isArray(v.gaps),
      meta: { ...meta, purpose: "gaps" },
    });
    for (const g of out.json.gaps) {
      const evidence = (g.evidence || []).filter((e) => corpus.papers[e]);
      if (g.statement && evidence.length && !corpus.gaps.some((x) => x.statement === g.statement)) {
        corpus.gaps.push({ statement: String(g.statement).slice(0, 500), type: String(g.type || "open_problem").slice(0, 40), evidence, quote: String(g.quote || "").slice(0, 300), still_open: "" });
      }
    }
  } catch {
    // ideas can still be drawn from the papers directly
  }
}

export function synthUser({ corpus, studentBrief, gaps, feedback, avoid, focus }) {
  const datasetLines = Object.values(corpus.datasets).map((d) => `${d.label} ${d.title} (${d.source})${d.series ? " [yearly figures by country]" : ""}${d.description ? `: ${short(d.description, 160)}` : ""}`).join("\n");
  const labels = [...new Set([...gaps.flatMap((g) => g.evidence), ...Object.keys(corpus.papers)])].slice(0, 30);
  const focusBlock = focus ? `\nYOUR GAP (build the idea on this; it must be clearly different from ideas built on other gaps):\n[${focus.type}] ${focus.statement} (evidence: ${focus.evidence.join(", ")})${focus.quote ? ` | "${focus.quote}"` : ""}${focus.still_open ? ` | still open because: ${focus.still_open}` : ""}\n` : "";
  return `Student brief:\n${studentBrief}\n${feedback ? `\nStudent feedback on earlier ideas (act on it): ${feedback}\n` : ""}${avoid.length ? `\nDo NOT repeat these existing ideas: ${avoid.join("; ")}\n` : ""}${focusBlock}
${focus ? "OTHER GAPS (background only)" : "GAPS"}:\n${gaps.map((g, i) => `G${i + 1} [${g.type}] ${g.statement} (evidence: ${g.evidence.join(", ")})${g.still_open ? ` | still open because: ${g.still_open}` : ""}`).join("\n") || "(none recorded: derive gaps from the papers' future work and limitations)"}

PAPERS:\n${corpus.digest(labels)}

DATASETS:\n${datasetLines || "(none found)"}

PROJECTS ON GITHUB (already built by others):\n${Object.values(corpus.repos || {}).map((r) => `${r.label} ${r.id} (${r.stars} stars${r.language ? `, ${r.language}` : ""}${r.pushedAt ? `, updated ${r.pushedAt.slice(0, 4)}` : ""}): ${short(r.description, 180)}`).join("\n") || "(none found)"}`;
}

// One writer per idea, all in parallel, each built mainly on a different gap: fast (the time of the slowest
// single idea) and diverse by construction. Anything dropped (ungrounded, duplicate) is topped up once.
export async function synthesise({ env, ai, corpus, studentBrief, quota, meta, feedback = "", avoid = [], emit = () => {} }) {
  const paperIds = new Set(Object.keys(corpus.papers));
  const datasetIds = new Set(Object.keys(corpus.datasets));
  const repoIds = new Set(Object.keys(corpus.repos || {}));
  const tracks = Object.keys(quota).filter((t) => quota[t] > 0);
  // Interleave tracks so each track gets a spread of the gaps (the agent records the strongest first)
  const slots = [];
  for (let round = 0; slots.length < tracks.reduce((n, t) => n + quota[t], 0); round++) {
    for (const t of tracks) if (round < quota[t]) slots.push(t);
  }
  const gaps = corpus.gaps.length ? corpus.gaps : [null];
  const write = async (track, gapIndex, avoidTitles, attempt, { fastOnly = false } = {}) => {
    const t0 = Date.now();
    const focus = gaps[gapIndex % gaps.length] || null;
    if (focus) emit({ type: "activity", kind: "write", text: humanise(focus.statement, corpus) });
    try {
      const request = {
        model: fastOnly ? MODELS.fallback : MODELS.deep,
        messages: [
          { role: "system", content: synthSystem({ track, count: 1, quotaNote: focus ? `Build it on YOUR GAP${attempt ? ", from a different angle than the ideas listed to avoid" : ""}; other gaps may only strengthen it.` : attempt ? "Take a different angle than the ideas listed to avoid." : "" }) },
          { role: "user", content: synthUser({ corpus, studentBrief, gaps: corpus.gaps.filter((g) => g !== focus), feedback, avoid: [...avoid, ...avoidTitles], focus }) },
        ],
        temperature: 0.75,
        maxTokens: 3500,
        validate: (v) => Array.isArray(v.ideas) && v.ideas.length > 0,
        meta: { ...meta, purpose: `ideas:${track}` },
      };
      const call = fastOnly ? ai.chatJson(env, { ...request, fallbacks: [] }) : hedgedJson(ai, env, request, 40000);
      // A straggler is abandoned; spare writers cover for it
      const out = await Promise.race([call, new Promise((_, reject) => setTimeout(() => reject(new Error("took too long")), fastOnly ? 35000 : 55000))]);
      const [idea] = validateIdeas(out.json.ideas, { paperIds, datasetIds, repoIds, tracks: [track], existingTitles: avoid });
      emit({ type: "log", icon: "idea", text: idea ? `${TRACK_LABEL[track]}: ${idea.title}` : `A ${track} idea was dropped (not grounded in the papers)`, ms: Date.now() - t0 });
      return idea || null;
    } catch (err) {
      emit({ type: "log", icon: "idea", text: `A ${track} writer failed: ${err.message}`, ms: Date.now() - t0 });
      return null;
    }
  };

  const candidates = [];
  let ideas = [];
  const rank = (i) => i.feasibility * 2 + i.novelty_score;
  const add = (list) => {
    candidates.push(...list.filter(Boolean));
    // Re-select over every candidate so far: strongest first, distinct, within each track's quota
    ideas = selectDistinct([...candidates].sort((a, b) => rank(b) - rank(a)), quota);
  };
  // A few spare writers run in the same round (on further gaps), so dropped or duplicate ideas rarely
  // need a second, slower round
  const spares = Math.min(6, Math.max(2, Math.ceil(slots.length / 2)));
  const firstRound = [...slots, ...Array.from({ length: spares }, (_, i) => tracks[i % tracks.length])];
  add(await Promise.all(firstRound.map((track, i) => write(track, i, [], 0))));

  // Top-up rounds for any track that came back short, on gaps not used yet; the last one uses the fast
  // model so the student always gets their full set promptly
  let offset = firstRound.length;
  // Top-ups use the fast model, with two writers per missing idea, so one quick round usually finishes the set
  for (let round = 0; round < 2; round++) {
    const missing = tracks.flatMap((t) => Array(Math.max(0, quota[t] - ideas.filter((i) => i.track === t).length)).fill(t));
    if (!missing.length) break;
    const titles = candidates.map((i) => i.title);
    const writers = missing.flatMap((t) => [t, t]);
    add(await Promise.all(writers.map((track, i) => write(track, offset + i, titles, 1, { fastOnly: true }))));
    offset += writers.length;
  }

  // Order: tracks in the student's order, strongest first within each
  ideas = tracks.flatMap((t) => ideas.filter((i) => i.track === t));
  // Attach the real paper and dataset details the UI and the project need
  return ideas.map((idea) => humaniseIdea({
    ...idea,
    evidence: idea.evidence.map((e) => ({ ...e, ...pickPaper(corpus.papers[e.paper]) })),
    datasets: idea.datasets.map((d) => ({ ...d, ...pickDataset(corpus.datasets[d.id]) })),
    prior_work: (idea.prior_work || []).map((w) => ({ ...w, ...pickRepo(corpus.repos[w.repo]) })),
  }, corpus));
}

// "Built before": one GitHub search per idea (using the writer's github_query), for projects close to it that
// the research didn't already surface. Needs the GitHub token: ten searches at once would exceed GitHub's
// limit for anonymous use. Found projects are listed as "similar"; the ones the writer cited stay first.
export async function checkBuiltBefore({ ideas, tools, corpus, emit = () => {} }) {
  if (!tools.searchGithub || !tools.githubPerIdea) return;
  emit({ type: "activity", kind: "search", text: "Checking GitHub for projects like each idea" });
  let withPrior = 0;
  await pool(ideas, 3, async (idea) => {
    const q = idea.github_query || idea.title;
    let found = [];
    try {
      found = await tools.searchGithub(q);
    } catch {
      return;
    }
    const have = new Set((idea.prior_work || []).map((w) => w.id));
    const extra = found.filter((r) => !have.has(r.id)).slice(0, Math.max(0, 4 - have.size))
      .map((r) => ({ repo: corpus.addRepo(r), relation: "similar", how: "", ...pickRepo(corpus.repos[corpus.repoById[r.id]]) }));
    idea.prior_work = [...(idea.prior_work || []), ...extra];
    if (idea.prior_work.length) withPrior++;
  });
  emit({ type: "log", icon: "code", text: withPrior ? `GitHub: ${withPrior} of ${ideas.length} ideas have similar projects to learn from or build on` : "GitHub: no close projects found for these ideas" });
}

const TRACK_LABEL = { applied: "Applied", entrepreneurship: "Entrepreneurship", thesis: "Thesis" };

// Similarity on distinctive words. Words most candidates share ("offline", "reading", "Ghana" for a student
// building offline reading tools in Ghana) describe the student's context, not the idea, so they're ignored.
const STOP = new Set(["with", "that", "this", "from", "into", "using", "based", "their", "for", "the", "and", "app", "apps", "tool", "system", "platform", "an", "a", "of", "in", "on", "to", "no", "exist", "exists", "new", "how", "does", "what"]);
export const terms = (s) => new Set(String(s || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.replace(/(ing|ed|es|s)$/, "")));
const overlap = (x, y, ignore) => {
  const a = [...x].filter((w) => !ignore.has(w));
  const b = new Set([...y].filter((w) => !ignore.has(w)));
  if (!a.length || !b.size) return 0;
  return a.filter((w) => b.has(w)).length / Math.min(a.length, b.size);
};
// Words appearing in more than `share` of the texts (only once there are enough texts to tell)
export function contextWords(texts, share = 0.5) {
  const sets = texts.map(terms);
  if (sets.length < 4) return new Set();
  const df = new Map();
  for (const set of sets) for (const w of set) df.set(w, (df.get(w) || 0) + 1);
  return new Set([...df].filter(([, n]) => n / sets.length > share).map(([w]) => w));
}
const overlapText = (a, b, context) => overlap(terms(a), terms(b), context);
export function similarIdeas(a, b, context = new Set()) {
  return overlap(terms(a.title), terms(b.title), context) >= 0.6 || overlap(terms(`${a.title} ${a.one_liner}`), terms(`${b.title} ${b.one_liner}`), context) >= 0.55;
}
// Best-first selection of distinct ideas, up to each track's quota
export function selectDistinct(candidates, quota) {
  const context = contextWords(candidates.map((c) => c.title));
  const chosen = [];
  for (const idea of candidates) {
    if (chosen.filter((i) => i.track === idea.track).length >= (quota[idea.track] || 0)) continue;
    if (chosen.some((other) => other.title.toLowerCase() === idea.title.toLowerCase() || similarIdeas(other, idea, context))) continue;
    chosen.push(idea);
  }
  return chosen;
}

// The agent cites papers, datasets and gaps by short labels (P4, D10, G2). Students should never see
// those: papers become "Surname et al. (year)", datasets their title, and gap labels are dropped.
function baseRef(p) {
  const first = (p.authors || []).map((a) => (typeof a === "string" ? a : a && a.name) || "").find(Boolean);
  const surname = first ? first.trim().split(/\s+/).pop() : null;
  const who = surname ? `${surname}${(p.authors || []).length > 1 ? " et al." : ""}` : `“${short(p.title, 60)}”`;
  return { who, year: String(p.year || "n.d.") };
}
// Author-year references, with a/b/c suffixes when two papers would otherwise look the same
const refCache = new WeakMap();
function paperRefs(papers) {
  if (refCache.has(papers)) return refCache.get(papers);
  const groups = new Map();
  for (const [label, p] of Object.entries(papers || {})) {
    const { who, year } = baseRef(p);
    const key = `${who}|${year}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ label, who, year });
  }
  const refs = {};
  for (const list of groups.values()) {
    list.forEach((r, i) => (refs[r.label] = `${r.who} (${r.year}${list.length > 1 ? String.fromCharCode(97 + i) : ""})`));
  }
  refCache.set(papers, refs);
  return refs;
}
export function humanise(text, corpus) {
  if (typeof text !== "string" || !text) return text;
  return text
    .replace(/\[?\b(P|D|R)(\d{1,3})\b\]?/g, (match, kind, n) => {
      if (kind === "P") return paperRefs(corpus.papers)[`P${n}`] || match;
      if (kind === "R") {
        const r = (corpus.repos || {})[`R${n}`];
        return r ? `the ${r.id} project on GitHub` : match;
      }
      const d = corpus.datasets[`D${n}`];
      return d ? `the “${d.title}” dataset` : match;
    })
    .replace(/\bG\d{1,2}\b(,\s*evidence\b)?:?/g, "")
    .replace(/\(\s*[,;]?\s*/g, "(")
    .replace(/\s*[,;]\s*\)/g, ")")
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;:])/g, "$1")
    .trim();
}
export function humaniseIdea(idea, corpus) {
  const walk = (v, key) => {
    if (typeof v === "string") return ["paper", "id", "label"].includes(key) ? v : humanise(v, corpus);
    if (Array.isArray(v)) return v.map((x) => walk(x, key));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
    return v;
  };
  return walk(idea, "");
}

const pickPaper = (p) => (p ? { label: p.label, id: p.id, title: p.title, year: p.year, authors: p.authors, venue: p.venue, doi: p.doi, url: p.url } : {});
const pickRepo = (r) => (r ? { label: r.label, id: r.id, url: r.url, description: r.description, stars: r.stars, language: r.language, pushedAt: r.pushedAt, license: r.license } : {});
const pickDataset = (d) => (d ? { label: d.label, id: d.id, title: d.title, source: d.source, url: d.url, series: Boolean(d.series), unit: d.unit || "" } : {});
