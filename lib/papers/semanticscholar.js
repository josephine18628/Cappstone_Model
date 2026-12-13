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

export async function search(query, limit = 10, env = {}) {
  const data = await getJson(`${API}/search?query=${encodeURIComponent(query)}&limit=${limit}&fields=${FIELDS}`, { ttl: 3600, headers: headers(env), timeout: 4000 });
  return (data.data || []).map(normalize);
}

// id: "DOI:10.x/y", "arXiv:2312.10997", "PMCID:123" or a Semantic Scholar paper id
export async function byId(id, env = {}) {
  return normalize(await getJson(`${API}/${encodePath(id)}?fields=${FIELDS}`, { ttl: 86400, headers: headers(env), timeout: 4000 }));
}
