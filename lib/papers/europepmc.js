// Europe PMC REST API: https://europepmc.org/RestfulWebService
import { getJson, stripTags, clean, normalizeDoi, yearFrom } from "./util.js";

const API = "https://www.ebi.ac.uk/europepmc/webservices/rest";

function normalize(r) {
  const urls = (r.fullTextUrlList && r.fullTextUrlList.fullTextUrl) || [];
  const pdf = urls.find((u) => u.documentStyle === "pdf" && /open|free/i.test(u.availability || ""));
  return {
    title: stripTags(r.title).replace(/\.$/, ""),
    authors: (r.authorList && r.authorList.author ? r.authorList.author.map((a) => clean(a.fullName)) : String(r.authorString || "").split(/,\s*/)).filter(Boolean),
    date: r.firstPublicationDate || "",
    year: yearFrom(r.firstPublicationDate || r.pubYear),
    venue: clean((r.journalInfo && r.journalInfo.journal && r.journalInfo.journal.title) || r.journalTitle || r.bookOrReportDetails?.publisher),
    abstract: stripTags(r.abstractText),
    doi: normalizeDoi(r.doi),
    pmcid: r.pmcid || "",
    pmid: r.pmid || "",
    citations: r.citedByCount ?? null,
    url: r.pmcid ? `https://europepmc.org/article/PMC/${r.pmcid}` : r.pmid ? `https://europepmc.org/article/MED/${r.pmid}` : "",
    pdfUrl: pdf ? pdf.url : "",
    isOpenAccess: r.isOpenAccess === "Y",
    // Full-text JATS XML is only served for open-access PMC articles
    jatsUrl: r.pmcid && r.isOpenAccess === "Y" && r.inEPMC === "Y" ? `${API}/${r.pmcid}/fullTextXML` : "",
  };
}

// Europe PMC can be slow; "lite" results (no abstracts) come back faster for search
async function query(q, limit, { ttl, resultType, timeout }) {
  const url = `${API}/search?query=${encodeURIComponent(q)}&format=json&pageSize=${limit}&resultType=${resultType}`;
  const data = await getJson(url, { ttl, timeout });
  return data.resultList.result.map(normalize);
}

export function search(q, limit = 10) {
  return query(q, limit, { ttl: 3600, resultType: "lite", timeout: 8000 });
}

export async function byPmcid(pmcid) {
  return (await query(`PMCID:${pmcid}`, 1, { ttl: 86400, resultType: "core", timeout: 12000 }))[0] || null;
}

export async function byDoi(doi) {
  return (await query(`DOI:"${doi}"`, 1, { ttl: 86400, resultType: "core", timeout: 12000 }))[0] || null;
}
