// Search and look up papers across every source, merged into one record per paper.
import * as arxiv from "./arxiv.js";
import * as crossref from "./crossref.js";
import * as openalex from "./openalex.js";
import * as europepmc from "./europepmc.js";
import * as huggingface from "./huggingface.js";
import * as semanticscholar from "./semanticscholar.js";
import * as unpaywall from "./unpaywall.js";
import * as core from "./core.js";
import { normalizeDoi, normalizeArxivId, cacheKey } from "./util.js";

export const SOURCES = {
  arxiv: { label: "arXiv", search: (q, n) => arxiv.search(q, n) },
  openalex: { label: "OpenAlex", search: (q, n, env) => { if (env) openalex.setApiKey(env.OPENALEX_API || env.OPENALEX_API_KEY); return openalex.search(q, n); } },
  crossref: { label: "Crossref", search: (q, n) => crossref.search(q, n) },
  europepmc: { label: "Europe PMC", search: (q, n) => europepmc.search(q, n) },
  huggingface: { label: "Hugging Face", search: (q, n) => huggingface.search(q, n) },
  semanticscholar: { label: "Semantic Scholar", search: (q, n, env) => semanticscholar.search(q, n, env) },
  core: { label: "CORE", search: (q, n, env) => core.search(q, n, env) },
};

// Source order decides whose value wins when two sources disagree on a field
const PRIORITY = ["arxiv", "europepmc", "openalex", "semanticscholar", "crossref", "core", "huggingface", "unpaywall"];
// Sources used for lookups only (no search)
const EXTRA_LABELS = { unpaywall: "Unpaywall" };

// Stable Kowari id for a paper: arXiv first (full text is reliably available), then DOI, PMC, OpenAlex, S2
export function paperId(p) {
  if (p.arxivId) return `arxiv:${p.arxivId}`;
  if (p.doi) return `doi:${p.doi}`;
  if (p.pmcid) return `pmc:${p.pmcid}`;
  if (p.openalexId) return `openalex:${p.openalexId}`;
  if (p.s2Id) return `s2:${p.s2Id}`;
  return "";
}

export function parsePaperId(id) {
  const m = String(id || "").match(/^(arxiv|doi|pmc|openalex|s2):(.+)$/i);
  if (!m) return null;
  const type = m[1].toLowerCase();
  const value = m[2].trim();
  if (type === "arxiv") return normalizeArxivId(value) ? { type, value: normalizeArxivId(value) } : null;
  if (type === "doi") return /^10\.\d{4,9}\/\S+$/.test(normalizeDoi(value)) ? { type, value: normalizeDoi(value) } : null;
  if (type === "pmc") return /^PMC\d+$/i.test(value) ? { type, value: value.toUpperCase() } : null;
  if (type === "openalex") return /^W\d+$/i.test(value) ? { type, value: value.toUpperCase() } : null;
  if (type === "s2") return /^[0-9a-f]{40}$/i.test(value) ? { type, value: value.toLowerCase() } : null;
  return null;
}

function mergeInto(target, source, sourceName) {
  for (const [key, value] of Object.entries(source)) {
    if (value === "" || value === null || value === undefined) continue;
    if (Array.isArray(value) && !value.length) continue;
    if (key === "citations") target.citations = Math.max(target.citations ?? 0, value);
    else if (key === "pdfUrls") target.pdfUrls = [...new Set([...(target.pdfUrls || []), ...value])];
    else if (key === "hf") target.hf = { ...value, ...(target.hf || {}) };
    else if (key === "isOpenAccess") target.isOpenAccess = target.isOpenAccess || value;
    else if (target[key] === undefined || target[key] === "" || (Array.isArray(target[key]) && !target[key].length)) target[key] = value;
  }
  if (!target.sources.includes(sourceName)) target.sources.push(sourceName);
  if (source.abstract && !target.abstractSource) target.abstractSource = sourceName;
  return target;
}

function emptyPaper() {
  return { sources: [], citations: null };
}

function finish(p) {
  p.id = paperId(p);
  p.authors = p.authors || [];
  p.sourceLabels = p.sources.map((s) => SOURCES[s]?.label || EXTRA_LABELS[s] || s);
  return p;
}

// timeoutMs (optional): give up on any one source after this long, so a slow source can't hold up the rest
export async function search(query, wanted, env, perSource = 10, { timeoutMs } = {}) {
  openalex.setApiKey(env.OPENALEX_API || env.OPENALEX_API_KEY);
  const names = wanted.length ? wanted.filter((s) => SOURCES[s]) : Object.keys(SOURCES);
  const timings = {};
  const settled = await Promise.allSettled(names.map((name) => {
    const started = Date.now();
    const run = SOURCES[name].search(query, perSource, env).finally(() => (timings[name] = Date.now() - started));
    if (!timeoutMs) return run;
    return Promise.race([run, new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error("slow"), { name: "TimeoutError" })), timeoutMs))]);
  }));

  const status = {};
  const groups = [];
  const byKey = new Map();

  settled.forEach((result, i) => {
    const name = names[i];
    if (result.status === "rejected") {
      const reason = result.reason || {};
      status[name] = { ok: false, error: reason.status === 429 ? "busy" : reason.name === "TimeoutError" ? "slow" : "unavailable", ms: timings[name] };
      return;
    }
    status[name] = { ok: true, count: result.value.length, ms: timings[name] };
    result.value.forEach((paper, rank) => {
      if (!paper.title) return;
      const keys = [paper.doi && `doi:${paper.doi}`, paper.arxivId && `arxiv:${paper.arxivId}`, paper.pmcid && `pmc:${paper.pmcid}`].filter(Boolean);
      let group = keys.map((k) => byKey.get(k)).find(Boolean);
      if (!group) {
        group = { paper: emptyPaper(), parts: [], bestRank: rank };
        groups.push(group);
      }
      group.parts.push({ name, paper });
      group.bestRank = Math.min(group.bestRank, rank);
      keys.forEach((k) => byKey.set(k, group));
    });
  });

  const results = groups.map((g) => {
    g.parts.sort((a, b) => PRIORITY.indexOf(a.name) - PRIORITY.indexOf(b.name));
    for (const part of g.parts) mergeInto(g.paper, part.paper, part.name);
    // Papers found by several sources rank a little higher
    g.score = g.bestRank - 0.75 * (g.parts.length - 1);
    return g;
  });
  results.sort((a, b) => a.score - b.score);

  return {
    results: results.map((g) => finish(g.paper)).filter((p) => p.id).map(summarize),
    status,
  };
}

// Search results don't need the heavier fields
function summarize(p) {
  const { pdfUrls, relatedIds, jatsUrl, ...rest } = p;
  if (rest.abstract && rest.abstract.length > 600) rest.abstract = rest.abstract.slice(0, 600).replace(/\s+\S*$/, "") + "…";
  return rest;
}

// Cached so the paper page and the full-text fetch see the same list of full-text options
export async function resolve(parsed, env) {
  openalex.setApiKey(env.OPENALEX_API || env.OPENALEX_API_KEY);
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const key = cacheKey(`paper:v2:${parsed.type}:${parsed.value}`);
  const started = Date.now();
  if (cache) {
    const hit = await cache.match(key);
    if (hit) return { ...(await hit.json()), timings: `cache;dur=${Date.now() - started}` };
  }
  const paper = await lookup(parsed, env);
  if (paper && cache) {
    await cache.put(key, new Response(JSON.stringify(paper), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=21600" } }));
  }
  return paper;
}

// Fetch everything we know about one paper. Failures of individual sources are ignored.
async function lookup(parsed, env) {
  const paper = emptyPaper();
  const parts = [];
  const started = Date.now();
  const timings = [];
  const safe = (name, promise) => {
    const t = Date.now();
    return promise
      .then((p) => { timings.push(`${name};dur=${Date.now() - t}`); return p && parts.push({ name, paper: p }); })
      .catch((err) => timings.push(`${name}-fail;dur=${Date.now() - t};desc="${err.status || err.name || "error"}"`));
  };
  const run = async (tasks) => {
    await Promise.all(tasks);
    parts.sort((a, b) => PRIORITY.indexOf(a.name) - PRIORITY.indexOf(b.name));
    for (const part of parts.splice(0)) mergeInto(paper, part.paper, part.name);
  };

  if (parsed.type === "arxiv") {
    paper.arxivId = parsed.value;
    await run([
      safe("arxiv", arxiv.byId(parsed.value)),
      safe("openalex", openalex.byDoi(`10.48550/arxiv.${parsed.value}`)),
      safe("semanticscholar", semanticscholar.byId(`arXiv:${parsed.value}`, env)),
    ]);
  } else if (parsed.type === "doi") {
    paper.doi = parsed.value;
    await run([
      safe("crossref", crossref.byDoi(parsed.value)),
      safe("openalex", openalex.byDoi(parsed.value)),
      safe("semanticscholar", semanticscholar.byId(`DOI:${parsed.value}`, env)),
    ]);
  } else if (parsed.type === "pmc") {
    paper.pmcid = parsed.value;
    await run([safe("openalex", openalex.byId(`pmcid:${parsed.value}`)), safe("europepmc", europepmc.byPmcid(parsed.value))]);
    if (paper.doi) await run([safe("crossref", crossref.byDoi(paper.doi))]);
  } else if (parsed.type === "openalex") {
    paper.openalexId = parsed.value;
    await run([safe("openalex", openalex.byId(parsed.value))]);
    if (paper.doi) await run([safe("crossref", crossref.byDoi(paper.doi))]);
  } else if (parsed.type === "s2") {
    paper.s2Id = parsed.value;
    await run([safe("semanticscholar", semanticscholar.byId(parsed.value, env))]);
  }

  if (!paper.title) return null;

  // Second pass: details that need an id discovered in the first pass
  const extras = {};
  const second = [];
  if (paper.arxivId) {
    if (!paper.sources.includes("arxiv")) second.push(safe("arxiv", arxiv.byId(paper.arxivId)));
    second.push(safe("huggingface", huggingface.byArxiv(paper.arxivId)));
    second.push(huggingface.repos(paper.arxivId).then((r) => (extras.hfRepos = r)).catch(() => {}));
  }
  // Unpaywall finds open-access copies (often in repositories) that the other sources miss
  if (paper.doi && !paper.doi.startsWith("10.48550/")) second.push(safe("unpaywall", unpaywall.byDoi(paper.doi)));
  // CORE often has the full text from a repository copy
  if (paper.doi && !paper.coreId) second.push(safe("core", core.byDoi(paper.doi, env)));
  if (paper.relatedIds && paper.relatedIds.length) {
    second.push(
      openalex.related(paper.relatedIds)
        .then((list) => (extras.related = list.map((r) => finish(mergeInto(emptyPaper(), r, "openalex"))).filter((r) => r.id)))
        .catch(() => {})
    );
  }
  await run(second);

  finish(paper);
  if (paper.hf || extras.hfRepos) paper.hf = { ...(paper.hf || {}), ...(extras.hfRepos || {}) };
  paper.related = (extras.related || []).map(({ id, title, year, citations, authors }) => ({ id, title, year, citations, authors: authors.slice(0, 3) }));
  paper.fulltext = fulltextCandidates(paper);
  delete paper.relatedIds;
  timings.push(`total;dur=${Date.now() - started}`);
  paper.timings = timings.join(", ");
  return paper;
}

// Where the full text can be fetched, best-structured first
export function fulltextCandidates(p) {
  const list = [];
  const add = (kind, label, url) => url && !list.some((c) => c.url === url) && list.push({ kind, label, url });
  if (p.arxivId) add("html", "arXiv HTML", `https://arxiv.org/html/${p.arxivId}`);
  // Europe PMC serves full-text XML for open-access PMC papers; if it isn't there the reader moves on
  const jats = p.jatsUrl || (p.pmcid && p.isOpenAccess ? `https://www.ebi.ac.uk/europepmc/webservices/rest/${p.pmcid}/fullTextXML` : "");
  if (jats) add("jats", "Europe PMC full text", jats);
  // CORE's extracted text: no layout, but sections can still be found in it
  if (p.coreId && p.coreHasText) add("text", "CORE full text", `https://core.ac.uk/works/${p.coreId}`);
  if (p.arxivId) add("pdf", "arXiv PDF", `https://arxiv.org/pdf/${p.arxivId}`);
  for (const url of p.pdfUrls || []) add("pdf", `PDF (${hostLabel(url)})`, url);
  if (p.pdfUrl) add("pdf", `PDF (${hostLabel(p.pdfUrl)})`, p.pdfUrl);
  return list.map((c, index) => ({ ...c, index }));
}

function hostLabel(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "publisher";
  }
}

export { fullText as coreFullText } from "./core.js";

export async function trending(limit) {
  return (await huggingface.trending(limit)).map((p) => {
    const paper = finish(mergeInto(emptyPaper(), p, "huggingface"));
    return summarize(paper);
  });
}
