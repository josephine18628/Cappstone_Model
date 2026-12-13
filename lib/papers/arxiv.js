// arXiv API (Atom feed): https://info.arxiv.org/help/api/index.html
import { getText, decodeEntities, clean, normalizeArxivId, normalizeDoi, yearFrom } from "./util.js";

const API = "https://export.arxiv.org/api/query";

function tag(xml, name) {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
  return m ? decodeEntities(m[1]) : "";
}

function parseEntry(entry) {
  const arxivId = normalizeArxivId(tag(entry, "id"));
  if (!arxivId) return null;
  const published = tag(entry, "published");
  const authors = [...entry.matchAll(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/g)].map((m) => clean(decodeEntities(m[1])));
  const categories = [...entry.matchAll(/<category[^>]*term="([^"]+)"/g)].map((m) => m[1]);
  return {
    title: clean(tag(entry, "title")),
    authors,
    date: published.slice(0, 10),
    year: yearFrom(published),
    venue: clean(tag(entry, "arxiv:journal_ref")) || "arXiv",
    abstract: clean(tag(entry, "summary")),
    doi: normalizeDoi(tag(entry, "arxiv:doi")),
    arxivId,
    categories,
    url: `https://arxiv.org/abs/${arxivId}`,
    pdfUrl: `https://arxiv.org/pdf/${arxivId}`,
    isOpenAccess: true,
  };
}

function parseFeed(xml) {
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => parseEntry(m[1])).filter(Boolean);
}

export async function search(query, limit = 10) {
  // Every word must match somewhere in the record
  const terms = query.split(/\s+/).filter(Boolean).slice(0, 12).map((t) => `all:${t.replace(/[^\p{L}\p{N}\-]/gu, "")}`).filter((t) => t !== "all:");
  if (!terms.length) return [];
  const url = `${API}?search_query=${encodeURIComponent(terms.join(" AND "))}&start=0&max_results=${limit}&sortBy=relevance`;
  return parseFeed(await getText(url, { ttl: 3600, accept: "application/atom+xml" }));
}

export async function byId(arxivId) {
  const url = `${API}?id_list=${encodeURIComponent(arxivId)}&max_results=1`;
  return parseFeed(await getText(url, { ttl: 86400, accept: "application/atom+xml" }))[0] || null;
}
