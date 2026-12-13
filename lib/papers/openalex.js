// OpenAlex API: https://docs.openalex.org
import { getJson, clean, normalizeDoi, normalizeArxivId, arxivIdFromDoi, encodePath, CONTACT_EMAIL } from "./util.js";

const API = "https://api.openalex.org/works";

// Without a key OpenAlex shares one small daily budget per IP, which Cloudflare's shared IPs use up.
// A free key (openalex.org/settings/api) gets its own budget; set it as the OPENALEX_API_KEY secret.
let apiKey = "";
export function setApiKey(key) {
  apiKey = key || "";
}
const auth = () => `mailto=${CONTACT_EMAIL}${apiKey ? `&api_key=${encodeURIComponent(apiKey)}` : ""}`;

// OpenAlex stores abstracts as {word: [positions]}
function rebuildAbstract(index) {
  if (!index) return "";
  const words = [];
  for (const [word, positions] of Object.entries(index)) for (const p of positions) words[p] = word;
  return clean(words.join(" "));
}

export function normalize(w) {
  const doi = normalizeDoi(w.doi);
  const ids = w.ids || {};
  const pdfUrls = [w.best_oa_location, ...(w.locations || [])]
    .map((l) => l && l.pdf_url)
    .filter(Boolean);
  return {
    title: clean(w.title || w.display_name),
    authors: (w.authorships || []).map((a) => clean(a.author && a.author.display_name)).filter(Boolean),
    date: w.publication_date || "",
    year: w.publication_year || null,
    venue: clean(w.primary_location && w.primary_location.source && w.primary_location.source.display_name),
    abstract: rebuildAbstract(w.abstract_inverted_index),
    doi,
    arxivId: normalizeArxivId(ids.arxiv) || arxivIdFromDoi(doi),
    pmcid: ids.pmcid ? String(ids.pmcid).match(/PMC\d+/)?.[0] || "" : "",
    pmid: ids.pmid ? String(ids.pmid).match(/\d+$/)?.[0] || "" : "",
    openalexId: String(w.id || "").replace("https://openalex.org/", ""),
    citations: w.cited_by_count ?? null,
    url: (w.primary_location && w.primary_location.landing_page_url) || (doi ? `https://doi.org/${doi}` : ""),
    pdfUrl: pdfUrls[0] || "",
    pdfUrls: [...new Set(pdfUrls)],
    isOpenAccess: !!(w.open_access && w.open_access.is_oa),
    keywords: (w.keywords || []).map((k) => k.display_name).slice(0, 8),
    relatedIds: (w.related_works || []).map((r) => r.replace("https://openalex.org/", "")).slice(0, 6),
  };
}

export async function search(query, limit = 10) {
  const url = `${API}?search=${encodeURIComponent(query)}&per-page=${limit}&${auth()}`;
  const data = await getJson(url, { ttl: 3600 });
  return data.results.map(normalize);
}

export async function byDoi(doi) {
  return normalize(await getJson(`${API}/doi:${encodePath(doi)}?${auth()}`, { ttl: 86400 }));
}

// id: an OpenAlex work id (W123) or an external id such as pmcid:PMC123
export async function byId(id) {
  return normalize(await getJson(`${API}/${String(id).replace(/[^\w:.-]/g, "")}?${auth()}`, { ttl: 86400 }));
}

export async function related(ids) {
  if (!ids.length) return [];
  const url = `${API}?filter=openalex:${ids.join("|")}&per-page=${ids.length}&select=id,doi,title,publication_year,cited_by_count,ids,authorships&${auth()}`;
  const data = await getJson(url, { ttl: 86400 });
  return data.results.map(normalize);
}
