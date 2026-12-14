// Server-side reading of a paper's full text for the idea agent: finds the conclusion, the
// future-work / next-steps passages and the limitations, which is where open problems live.
// Works on arXiv HTML, Europe PMC JATS XML and CORE's plain text (PDFs are left to the browser reader).
// Heading rules mirror src/app/sections.js so the reader and the agent agree on what a section is.
import { USER_AGENT } from "./util.js";

const CONCLUSION = /\b(conclusions?|concluding\s+remarks|final\s+remarks)\b|^summary(\s+and\s+\w+)?$/i;
const NEXT_STEPS = /\b(future\s+(work|works|directions?|research|perspectives?|prospects?|studies|developments?)|next\s+steps?|outlook|open\s+(problems?|questions?|challenges?)|further\s+(work|research|directions?)|limitations?\s+and\s+future|prospects?|recommendations?)\b/i;
const LIMITATIONS = /\blimitations?\b|\bthreats\s+to\s+validity\b|\bshortcomings\b/i;
const DISCUSSION = /\bdiscussion\b/i;
const STOP = /^(references|bibliography|acknowledge?ments?|appendix|appendices|supplementary|author contributions?|funding|conflicts? of interest|declaration|data availability|ethics)/i;
// Sentences that talk about what comes next or what is missing
const FUTURE_SENTENCE = /\b(future work|in (the )?future|future research|future studies|we (plan|intend|hope|aim) to|next steps?|further (work|research|investigation|study)|remains? (an )?(open|unclear|unexplored|challenging)|could be extended|will (explore|investigate|extend|study)|left for future|worth exploring|has not been|have not been|is lacking|are lacking|little (is known|research|work)|few studies|under-?explored|not yet)\b/i;
const LIMIT_SENTENCE = /\b(limitations?|limited (to|by)|only (evaluated|tested|considered|focus)|did not|does not (handle|address|consider|generali[sz]e)|cannot|small (sample|dataset)|single (site|country|dataset)|bias(ed)?|lack(s|ed)? of)\b/i;

const NUMBER_PREFIX = /^((\d{1,2}(\.\d{1,2}){0,2})|([IVX]{1,5})|([A-H]))[.)]?\s+/;
const NUMBERED = /^((\d{1,2}(\.\d{1,2}){0,2})|([IVX]{1,5})|([A-H]))[.)]?\s+[A-Z][\w\s,:&'’()-]{2,70}$/;
const KNOWN = /^(abstract|introduction|related work|background|methods?|methodology|results?|discussion|conclusions?|concluding remarks|summary|future work|limitations|outlook|references|bibliography|acknowledge?ments?|appendix)\b/i;

const MAX_SECTION = 2200;

export function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

const clean = (s) => decodeEntities(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

export function classify(title) {
  const t = title.replace(NUMBER_PREFIX, "").trim();
  if (!t) return null;
  if (STOP.test(t)) return "stop";
  if (NEXT_STEPS.test(t)) return "next";
  if (LIMITATIONS.test(t)) return "limitations";
  if (CONCLUSION.test(t) && !/statistics|of (the )?(data|results)/i.test(t)) return "conclusion";
  if (DISCUSSION.test(t)) return "discussion";
  return "other";
}

// HTML (arXiv's LaTeXML output and most publisher pages): split at heading tags
export function sectionsFromHtml(html) {
  const body = html.replace(/<(script|style|nav|header|footer|math)\b[\s\S]*?<\/\1>/gi, " ");
  const re = /<h([1-4])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  const marks = [];
  let m;
  while ((m = re.exec(body))) marks.push({ title: clean(m[2]), start: m.index, end: re.lastIndex });
  return marks.map((mark, i) => ({ title: mark.title, text: clean(body.slice(mark.end, i + 1 < marks.length ? marks[i + 1].start : body.length)) })).filter((s) => s.title);
}

// JATS XML (Europe PMC): every <sec> with its <title>; nested sections are read separately
export function sectionsFromJats(xml) {
  const body = (/<body\b[\s\S]*?<\/body>/i.exec(xml) || [xml])[0].replace(/<(table-wrap|fig|disp-formula|ref-list)\b[\s\S]*?<\/\1>/gi, " ");
  const re = /<title\b[^>]*>([\s\S]*?)<\/title>/gi;
  const marks = [];
  let m;
  while ((m = re.exec(body))) marks.push({ title: clean(m[1]), start: m.index, end: re.lastIndex });
  const sections = marks.map((mark, i) => ({ title: mark.title, text: clean(body.slice(mark.end, i + 1 < marks.length ? marks[i + 1].start : body.length)) })).filter((s) => s.title);
  const abstract = /<abstract\b[^>]*>([\s\S]*?)<\/abstract>/i.exec(xml);
  return abstract ? [{ title: "Abstract", text: clean(abstract[1]) }, ...sections] : sections;
}

// Plain text (CORE): headings are short lines that look like "5. Conclusion" or a known section name
export function sectionsFromText(text) {
  const lines = text.replace(/\r/g, "").split("\n");
  const sections = [];
  let current = { title: "Start", lines: [] };
  for (const raw of lines) {
    const line = raw.trim();
    const isHeading = line.length > 2 && line.length < 80 && !/[.:;,]$/.test(line) && (NUMBERED.test(line) || KNOWN.test(line.replace(NUMBER_PREFIX, "")) && line.split(" ").length <= 6);
    if (isHeading) {
      sections.push(current);
      current = { title: line, lines: [] };
    } else if (line) current.lines.push(line);
  }
  sections.push(current);
  return sections.map((s) => ({ title: s.title, text: s.lines.join(" ").replace(/\s+/g, " ").trim() })).filter((s) => s.text);
}

function trim(text, max = MAX_SECTION) {
  if (text.length <= max) return text;
  return text.slice(0, max).replace(/\s+\S*$/, "") + "…";
}

const sentences = (text) => (text.match(/[^.!?]+[.!?]+(?=\s|$)/g) || [text]).map((s) => s.trim()).filter((s) => s.length > 30);

// Pick the passages the agent cares about from a list of sections
export function pickInsights(sections) {
  const kinds = sections.map((s) => ({ ...s, kind: classify(s.title) }));
  // Anything after References is back matter
  const stopAt = kinds.findIndex((s, i) => s.kind === "stop" && i > 2);
  const main = stopAt === -1 ? kinds : kinds.slice(0, stopAt);
  const of = (kind) => main.filter((s) => s.kind === kind && s.text.length > 80);

  const conclusion = of("conclusion").slice(-1)[0] || of("discussion").slice(-1)[0];
  const next = of("next");
  const limitations = of("limitations");

  const futureSentences = [];
  const limitSentences = [];
  for (const s of [conclusion, ...of("discussion")].filter(Boolean)) {
    for (const sentence of sentences(s.text)) {
      if (FUTURE_SENTENCE.test(sentence) && !futureSentences.includes(sentence)) futureSentences.push(sentence);
      else if (LIMIT_SENTENCE.test(sentence) && !limitSentences.includes(sentence)) limitSentences.push(sentence);
    }
  }
  return {
    conclusion: conclusion ? trim(conclusion.text) : null,
    futureWork: next.length ? trim(next.map((s) => s.text).join(" ")) : futureSentences.length ? trim(futureSentences.slice(0, 6).join(" ")) : null,
    limitations: limitations.length ? trim(limitations.map((s) => s.text).join(" ")) : limitSentences.length ? trim(limitSentences.slice(0, 5).join(" ")) : null,
    sectionTitles: main.map((s) => s.title).slice(0, 30),
  };
}

// Limitation and future-work sentences that appear in an abstract
export function abstractSignals(abstract) {
  if (!abstract) return { futureWork: null, limitations: null };
  const all = sentences(abstract);
  const future = all.filter((s) => FUTURE_SENTENCE.test(s));
  const limits = all.filter((s) => LIMIT_SENTENCE.test(s) && !future.includes(s));
  return { futureWork: future.length ? future.join(" ") : null, limitations: limits.length ? limits.join(" ") : null };
}

async function fetchText(url, accept, timeoutMs) {
  const res = await fetch(url, { headers: { Accept: accept, "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(timeoutMs), cf: { cacheTtl: 86400, cacheEverything: true } });
  if (!res.ok) return null;
  const length = Number(res.headers.get("Content-Length") || 0);
  if (length > 8 * 1024 * 1024) return null;
  return res.text();
}

// Read the best structured full text available for a resolved paper. Never throws.
export async function readFullText(paper, { coreFullText, timeoutMs = 9000 } = {}) {
  const candidates = paper.fulltext || [];
  for (const c of candidates) {
    try {
      if (c.kind === "html") {
        const html = await fetchText(c.url, "text/html", timeoutMs);
        const sections = html && sectionsFromHtml(html);
        if (sections && sections.length > 3) return { source: c.label, ...pickInsights(sections) };
      } else if (c.kind === "jats") {
        const xml = await fetchText(c.url, "application/xml", timeoutMs);
        const sections = xml && sectionsFromJats(xml);
        if (sections && sections.length > 3) return { source: c.label, ...pickInsights(sections) };
      } else if (c.kind === "text" && coreFullText && paper.coreId) {
        const text = await Promise.race([coreFullText(paper.coreId), new Promise((r) => setTimeout(() => r(null), timeoutMs))]);
        const sections = text && sectionsFromText(text);
        if (sections && sections.length > 3) return { source: c.label, ...pickInsights(sections) };
      }
    } catch {
      // try the next source
    }
  }
  return null;
}
