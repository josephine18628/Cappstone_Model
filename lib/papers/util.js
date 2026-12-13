// Shared helpers for talking to the paper sources.
export const CONTACT_EMAIL = "developers@oadigismartsecurity.com";
export const USER_AGENT = `Kowari/1.0 (https://kowari.visiostudioworks.com; mailto:${CONTACT_EMAIL})`;

// Cloudflare's cache only keeps entries keyed on our own zone, so keys live under our domain
const CACHE_ORIGIN = "https://kowari.visiostudioworks.com/__cache/";
export function cacheKey(name) {
  return new Request(CACHE_ORIGIN + encodeURIComponent(name), { method: "GET" });
}

// GET with a timeout and an edge cache in front, so repeat lookups don't hit the source again
export async function cachedFetch(url, { ttl = 3600, timeout = 8000, headers = {}, accept = "application/json" } = {}) {
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const key = cacheKey(`fetch:${url}`);
  if (cache) {
    const hit = await cache.match(key);
    if (hit) return hit;
  }
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: accept, ...headers },
    signal: AbortSignal.timeout(timeout),
    cf: { cacheTtl: ttl, cacheEverything: true },
  });
  if (!res.ok) throw new SourceError(res.status, url);
  if (cache) {
    const copy = new Response(res.clone().body, res);
    copy.headers.set("Cache-Control", `public, max-age=${ttl}`);
    await cache.put(key, copy);
  }
  return res;
}

export class SourceError extends Error {
  constructor(status, url) {
    super(`HTTP ${status} from ${new URL(url).hostname}`);
    this.status = status;
  }
}

export async function getJson(url, opts) {
  return (await cachedFetch(url, opts)).json();
}

export async function getText(url, opts) {
  return (await cachedFetch(url, { accept: "*/*", ...opts })).text();
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

export function stripTags(s) {
  if (!s) return "";
  return decodeEntities(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

export function clean(s) {
  return s ? String(s).replace(/\s+/g, " ").trim() : "";
}

export function normalizeDoi(doi) {
  if (!doi) return "";
  return String(doi).trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:/i, "").toLowerCase();
}

// arXiv IDs: new style 2312.10997(v2) or old style hep-th/9901001
export function normalizeArxivId(id) {
  if (!id) return "";
  const m = String(id).trim().match(/(\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(v\d+)?$/i);
  return m ? m[1] : "";
}

// arXiv DOIs registered by DataCite look like 10.48550/arxiv.2312.10997
export function arxivIdFromDoi(doi) {
  const m = normalizeDoi(doi).match(/^10\.48550\/arxiv\.(.+)$/);
  return m ? normalizeArxivId(m[1]) : "";
}

export function yearFrom(date) {
  const m = date && String(date).match(/\d{4}/);
  return m ? Number(m[0]) : null;
}

// Encode a value for a URL path but keep DOI slashes, which the sources expect unescaped
export const encodePath = (s) => String(s).split("/").map(encodeURIComponent).join("/");
