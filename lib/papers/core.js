// CORE API v3: open-access papers aggregated from repositories, often with full text.
// Needs an API key (the CORE_API secret).
import { getJson, clean, normalizeDoi, normalizeArxivId, yearFrom } from "./util.js";

const API = "https://api.core.ac.uk/v3";

const headers = (env) => ({ Authorization: `Bearer ${env.CORE_API}` });

function normalize(w) {
  const download = (w.links || []).find((l) => l.type === "download");
  const pdfUrl = w.downloadUrl || (download && download.url) || "";
  return {
    title: clean(w.title),
    authors: (w.authors || []).map((a) => clean(a.name)).filter(Boolean),
    date: (w.publishedDate || "").slice(0, 10),
    year: w.yearPublished || yearFrom(w.publishedDate),
    venue: clean((w.journals || [])[0]?.title || w.publisher),
    abstract: clean(w.abstract),
    doi: normalizeDoi(w.doi),
    arxivId: normalizeArxivId(w.arxivId),
    coreId: w.id ? String(w.id) : "",
    coreHasText: !!(w.fullText && w.fullText.length > 2000),
    citations: w.citationCount ?? null,
    url: w.id ? `https://core.ac.uk/works/${w.id}` : "",
    pdfUrl: /^https?:\/\//.test(pdfUrl) ? pdfUrl : "",
    isOpenAccess: !!pdfUrl,
  };
}

export async function search(query, limit = 10, env = {}) {
  if (!env.CORE_API) throw Object.assign(new Error("CORE is not configured"), { status: 401 });
  const data = await getJson(`${API}/search/works?q=${encodeURIComponent(query)}&limit=${limit}`, { ttl: 3600, timeout: 8000, headers: headers(env) });
  return (data.results || []).map(normalize).filter((p) => p.title);
}

export async function byDoi(doi, env = {}) {
  if (!env.CORE_API) return null;
  const data = await getJson(`${API}/search/works?q=${encodeURIComponent(`doi:"${doi}"`)}&limit=3`, { ttl: 86400, timeout: 7000, headers: headers(env) });
  // Prefer the record that has full text
  const results = (data.results || []).map(normalize).filter((p) => p.doi === normalizeDoi(doi));
  return results.find((r) => r.coreHasText) || results[0] || null;
}

// Plain full text of one CORE work
export async function fullText(coreId, env = {}) {
  const data = await getJson(`${API}/works/${encodeURIComponent(coreId)}`, { ttl: 86400, timeout: 15000, headers: headers(env) });
  return data.fullText || "";
}
