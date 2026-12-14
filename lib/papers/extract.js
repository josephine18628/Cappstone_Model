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
    const line = raw.trim().replace(/^#{1,6}\s+/, "");
    const isHeading = line.length > 2 && line.length < 80 && !/[.:;,]$/.test(line) && (NUMBERED.test(line) || KNOWN.test(line.replace(NUMBER_PREFIX, "")) && line.split(" ").length <= 6);
    if (isHeading) {
      sections.push(current);
      current = { title: line, lines: [] };
    } else if (line) current.lines.push(line);
  }
  sections.push(current);
  return sections.map((s) => ({ title: s.title, text: s.lines.join(" ").replace(/\s+/g, " ").trim() })).filter((s) => s.text);
}

// Text from a PDF conversion often runs headings into the paragraph ("5 Conclusion and Future WorkWe
// introduced…"). Split it at numbered or line-start section headings so the usual rules can classify them.
const HEADING_WORDS = "Abstract|Introduction|Related Work|Background|Literature Review|Methods?|Methodology|Materials and Methods|Experiments?|Results?(?: and Discussion)?|Evaluation|Discussion|Conclusions?(?: and (?:Future Work|Future Directions|Outlook|Discussion|Recommendations))?|Concluding Remarks|Summary and Conclusions?|Future (?:Work|Directions|Research)|Limitations(?: and Future (?:Work|Directions))?|Recommendations|Acknowledge?ments?|References|Bibliography|Appendix";
const FLAT_HEADING = new RegExp(`(?:^|\\n)[ \\t#*]*((?:\\d{1,2}(?:\\.\\d{1,2})?\\.?|[IVX]{1,4}\\.)\\s*)?(${HEADING_WORDS})[ \\t:.]*(?=\\n|[A-Z\\[])|(?<=[.)\\]\\s])((?:\\d{1,2}(?:\\.\\d{1,2})?\\.?|[IVX]{1,4}\\.)\\s+)(${HEADING_WORDS})(?=[A-Z\\s:.\\[])|(?<=[.)\\]]\\s)(References|Bibliography|Acknowledge?ments?)(?=\\s*[\\[A-Z0-9])`, "g");

export function sectionsFromFlatText(text) {
  const marks = [];
  let m;
  FLAT_HEADING.lastIndex = 0;
  while ((m = FLAT_HEADING.exec(text))) {
    const title = `${(m[1] || m[3] || "").trim()} ${m[2] || m[4] || m[5]}`.trim();
    marks.push({ title, start: m.index, end: FLAT_HEADING.lastIndex });
    if (FLAT_HEADING.lastIndex === m.index) FLAT_HEADING.lastIndex++;
  }
  return marks
    .map((mark, i) => ({ title: mark.title, text: text.slice(mark.end, i + 1 < marks.length ? marks[i + 1].start : text.length).replace(/\s+/g, " ").trim() }))
    .filter((s) => s.text);
}

// JPEG page images embedded in a PDF (how most scanned papers are stored), in document order
export function extractJpegs(bytes, { minBytes = 20000 } = {}) {
  const out = [];
  const endMarker = [0x65, 0x6e, 0x64, 0x73, 0x74, 0x72, 0x65, 0x61, 0x6d]; // "endstream"
  for (let i = 0; i < bytes.length - 3; i++) {
    if (bytes[i] !== 0xff || bytes[i + 1] !== 0xd8 || bytes[i + 2] !== 0xff) continue;
    // The image ends at the last EOI (FF D9) before the stream's "endstream"
    let end = -1;
    for (let j = i + 3; j < bytes.length - endMarker.length; j++) {
      if (bytes[j] === 0x65 && endMarker.every((c, k) => bytes[j + k] === c)) {
        for (let k = j; k > i; k--) if (bytes[k - 1] === 0xff && bytes[k] === 0xd9) { end = k + 1; break; }
        break;
      }
    }
    if (end === -1) continue;
    if (end - i >= minBytes) out.push(bytes.subarray(i, end));
    i = end - 1;
  }
  return out;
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

async function fetchBytes(url, timeoutMs, maxBytes = 20 * 1024 * 1024) {
  const res = await fetch(url, { headers: { Accept: "application/pdf", "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok || Number(res.headers.get("Content-Length") || 0) > maxBytes) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  // Only real PDFs (publisher pages sometimes answer a PDF link with an HTML login page)
  return bytes.length <= maxBytes && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 ? bytes : null;
}

// A PDF: converted to text, or for scanned PDFs, the first and last pages read by OCR
async function readPdf(url, { toMarkdown, ocrImages, timeoutMs }) {
  const bytes = await fetchBytes(url, timeoutMs);
  if (!bytes) return null;
  if (toMarkdown) {
    const text = await toMarkdown(bytes);
    if (text && text.replace(/\s+/g, "").length > 3000) {
      // Accept whichever reading actually finds what the agent needs
      for (const sections of [sectionsFromFlatText(text), sectionsFromText(text)]) {
        const insights = pickInsights(sections);
        if (insights.conclusion || insights.futureWork || insights.limitations) return { ocr: false, ...insights };
      }
    }
  }
  if (ocrImages) {
    const pages = extractJpegs(bytes);
    if (!pages.length) return null;
    // The abstract is on the first page, the conclusion and future work on the last few
    const chosen = pages.length <= 4 ? pages : [pages[0], ...pages.slice(-3)];
    const text = await ocrImages(chosen);
    if (!text || text.length < 400) return null;
    for (const sections of [sectionsFromText(text), sectionsFromFlatText(text)]) {
      const insights = pickInsights(sections);
      if (insights.conclusion || insights.futureWork || insights.limitations) return { ocr: true, pagesRead: chosen.length, ...insights };
    }
  }
  return null;
}

// Read the best structured full text available for a resolved paper. Never throws.
// toMarkdown(bytes) and ocrImages(jpegs) are optional: with them, PDFs are read too (text, or OCR for scans).
export async function readFullText(paper, { coreFullText, toMarkdown, ocrImages, timeoutMs = 9000, maxPdfs = 1 } = {}) {
  const candidates = paper.fulltext || [];
  let pdfsTried = 0;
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
      } else if (c.kind === "pdf" && (toMarkdown || ocrImages) && pdfsTried < maxPdfs) {
        pdfsTried++;
        const out = await readPdf(c.url, { toMarkdown, ocrImages, timeoutMs });
        if (out && (out.conclusion || out.futureWork || out.limitations)) {
          const { ocr, pagesRead, ...insights } = out;
          return { source: ocr ? `${c.label} (OCR, ${pagesRead} pages)` : c.label, ...insights };
        }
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
