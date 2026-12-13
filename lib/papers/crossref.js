// Crossref REST API: https://www.crossref.org/documentation/retrieve-metadata/rest-api/
import { getJson, stripTags, clean, normalizeDoi, arxivIdFromDoi, encodePath, CONTACT_EMAIL } from "./util.js";

const API = "https://api.crossref.org/works";
const FIELDS = "DOI,title,abstract,author,published,issued,container-title,is-referenced-by-count,link,URL,type,license";

function normalize(item) {
  const doi = normalizeDoi(item.DOI);
  const dateParts = (item.published || item.issued || {})["date-parts"]?.[0] || [];
  const pdfLink = (item.link || []).find((l) => /pdf/i.test(l["content-type"] || "") && l["intended-application"] !== "text-mining");
  return {
    title: clean((item.title || [])[0]),
    authors: (item.author || []).map((a) => clean(a.name || [a.given, a.family].filter(Boolean).join(" "))).filter(Boolean),
    date: dateParts.length ? dateParts.map((p) => String(p).padStart(2, "0")).join("-") : "",
    year: dateParts[0] || null,
    venue: clean((item["container-title"] || [])[0]),
    abstract: stripTags(item.abstract).replace(/^abstract\s*/i, ""),
    doi,
    arxivId: arxivIdFromDoi(doi),
    citations: item["is-referenced-by-count"] ?? null,
    url: item.URL || (doi ? `https://doi.org/${doi}` : ""),
    pdfUrl: pdfLink ? pdfLink.URL : "",
    type: item.type || "",
  };
}

export async function search(query, limit = 10) {
  const url = `${API}?query.bibliographic=${encodeURIComponent(query)}&rows=${limit}&select=${FIELDS}&mailto=${CONTACT_EMAIL}`;
  const data = await getJson(url, { ttl: 3600 });
  return data.message.items.filter((i) => i.title && i.title.length).map(normalize);
}

export async function byDoi(doi) {
  const data = await getJson(`${API}/${encodePath(doi)}?mailto=${CONTACT_EMAIL}`, { ttl: 86400 });
  return normalize(data.message);
}
