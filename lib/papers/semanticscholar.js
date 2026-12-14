// Semantic Scholar Graph API. Works without a key on a shared, often busy pool; a key gives a dedicated rate limit.
import { getJson, clean, normalizeDoi, normalizeArxivId, yearFrom, encodePath } from "./util.js";

const API = "https://api.semanticscholar.org/graph/v1/paper";
const FIELDS = "title,abstract,authors,year,publicationDate,venue,externalIds,openAccessPdf,citationCount,tldr,url";

function normalize(p) {
  const ext = p.externalIds || {};
  return {
    title: clean(p.title),
    authors: (p.authors || []).map((a) => clean(a.name)).filter(Boolean),
    date: p.publicationDate || "",
    year: p.year || yearFrom(p.publicationDate),
    venue: clean(p.venue),
    abstract: clean(p.abstract),
    doi: normalizeDoi(ext.DOI),
    arxivId: normalizeArxivId(ext.ArXiv),
    pmcid: ext.PubMedCentral ? `PMC${String(ext.PubMedCentral).replace(/^PMC/, "")}` : "",
    s2Id: p.paperId || "",
    citations: p.citationCount ?? null,
    url: p.url || "",
    pdfUrl: (p.openAccessPdf && p.openAccessPdf.url) || "",
    tldr: clean(p.tldr && p.tldr.text),
  };
}

// Key from the SEMANTIC_SCHOLAR_API secret (S2_API_KEY also accepted)
const headers = (env) => {
  const key = env.SEMANTIC_SCHOLAR_API || env.S2_API_KEY;
  return key ? { "x-api-key": key } : {};
};

// Semantic Scholar allows about one request a second per key. Research fires many searches at once, so
// requests queue for a turn (per worker) instead of bouncing off the limit; a 429 is retried once after a
// second. A request that would wait more than MAX_WAIT is skipped (the other sources still answer).
const SPACING = 1100;
const MAX_WAIT = 6000;
let nextTurn = 0;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function turn({ spacing = SPACING, maxWait = MAX_WAIT } = {}) {
  const now = Date.now();
  const wait = Math.max(0, nextTurn - now);
  if (wait > maxWait) throw Object.assign(new Error("Semantic Scholar is busy"), { status: 429 });
  nextTurn = Math.max(now, nextTurn) + spacing;
  if (wait) await sleep(wait);
}
export const resetTurns = () => { nextTurn = 0; };

async function call(url, opts, pace = {}) {
  await turn(pace);
  try {
    return await getJson(url, opts);
  } catch (err) {
    if (err.status !== 429) throw err;
    await turn(pace);
    return getJson(url, opts);
  }
}

export async function search(query, limit = 10, env = {}, pace) {
  const data = await call(`${API}/search?query=${encodeURIComponent(query)}&limit=${limit}&fields=${FIELDS}`, { ttl: 3600, headers: headers(env), timeout: 4000 }, pace);
  return (data.data || []).map(normalize);
}

// id: "DOI:10.x/y", "arXiv:2312.10997", "PMCID:123" or a Semantic Scholar paper id
export async function byId(id, env = {}) {
  return normalize(await call(`${API}/${encodePath(id)}?fields=${FIELDS}`, { ttl: 86400, headers: headers(env), timeout: 4000 }));
}
