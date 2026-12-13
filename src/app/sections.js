// Finds a paper's abstract, conclusion and next steps / future work in its full text.
// Works on arXiv HTML (LaTeXML), Europe PMC JATS XML, and PDFs (via pdf.js), all parsed in the browser.

export const PDFJS_VERSION = "4.10.38";
const PDFJS_BASE = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}`;

let pdfjsPromise;
export function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import(`${PDFJS_BASE}/pdf.min.mjs`).then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}/pdf.worker.min.mjs`;
      return lib;
    });
  }
  return pdfjsPromise;
}

const CONCLUSION = /\b(conclusions?|concluding\s+remarks|final\s+remarks)\b|^summary(\s+and\s+\w+)?$/i;
const NEXT_STEPS = /\b(future\s+(work|works|directions?|research|perspectives?|prospects?|studies|developments?)|next\s+steps?|outlook|open\s+(problems?|questions?|challenges?)|further\s+(work|research|directions?)|limitations?\s+and\s+future|prospects?|recommendations?)\b/i;
const ABSTRACT = /^\s*abstract\b/i;
const STOP = /^(references|bibliography|acknowledge?ments?|appendix|appendices|supplementary|author contributions?|funding|conflicts? of interest|declaration|data availability|ethics)/i;
// Sentences inside the conclusion that talk about what comes next
const FUTURE_SENTENCE = /\b(future work|in (the )?future|future research|future studies|we (plan|intend|hope|aim) to|next steps?|further (work|research|investigation|study)|remains? (an )?open|could be extended|will (explore|investigate|extend|study)|left for future|worth exploring)\b/i;

const MAX_SECTION_CHARS = 6000;

// 1 for "3 Method" or "III. METHOD", 2 for "3.1 …" or IEEE "A. …", 3 for "3.1.2 …"
export function headingLevel(title) {
  const m = title.match(/^(\d{1,2}(?:\.\d{1,2}){0,3})\.?\s/);
  if (m) return Math.min(3, m[1].split(".").filter(Boolean).length);
  if (/^[A-H][.)]\s/.test(title)) return 2;
  return 1;
}

export function classify(title) {
  const t = title.replace(/^[\s\dIVXivx.:)-]+/, "").trim();
  if (STOP.test(t)) return "stop";
  if (NEXT_STEPS.test(t)) return "nextSteps";
  if (CONCLUSION.test(t) && !/statistics|of (the )?(data|results)/i.test(t)) return "conclusion";
  if (ABSTRACT.test(t)) return "abstract";
  return "other";
}

function tidy(text) {
  return text.replace(/\s+/g, " ").replace(/\s+([.,;:])/g, "$1").trim();
}

function trimSection(text) {
  text = tidy(text);
  return text.length > MAX_SECTION_CHARS ? text.slice(0, MAX_SECTION_CHARS).replace(/\s+\S*$/, "") + "…" : text;
}

// Turn a flat list of {title, text, page?} sections into the result we show
function summarize(sections, sourceLabel, kind) {
  const result = {
    source: sourceLabel,
    kind,
    outline: sections.map((s) => ({ title: s.title, page: s.page ?? null, top: s.top ?? 0, level: headingLevel(s.title), type: classify(s.title) })),
  };
  const pick = (type) => sections.filter((s) => classify(s.title) === type && s.text.trim().length > 40);

  const conclusions = pick("conclusion");
  // Papers without a conclusion often end on a Discussion section instead
  const discussions = sections.filter((s) => /discussion/i.test(s.title) && classify(s.title) === "other" && s.text.trim().length > 40);
  // Prefer a heading that literally says "Conclusion" over "Summary"
  const literal = conclusions.filter((s) => /conclu|final remarks/i.test(s.title));
  const closing = (literal.length ? literal : conclusions).slice(-1)[0] || discussions[discussions.length - 1];
  if (closing) {
    result.conclusion = { title: closing.title, text: trimSection(closing.text), page: closing.page ?? null, top: closing.top ?? 0, fallback: !conclusions.length };
  }
  const next = pick("nextSteps");
  if (next.length) {
    result.nextSteps = { title: next[0].title, text: trimSection(next.map((s) => s.text).join("\n\n")), page: next[0].page ?? null, top: next[0].top ?? 0 };
  } else {
    // No dedicated section: pull forward-looking sentences from the closing sections
    const closingSections = [closing, ...discussions, ...sections.filter((s) => /limitation/i.test(s.title))].filter(Boolean);
    const seen = new Set();
    const sentences = [];
    for (const s of closingSections) {
      for (const sentence of tidy(s.text).match(/[^.!?]+[.!?]+/g) || []) {
        if (FUTURE_SENTENCE.test(sentence) && !seen.has(sentence)) {
          seen.add(sentence);
          sentences.push(sentence.trim());
        }
      }
    }
    if (sentences.length) {
      const from = closingSections.find((s) => sentences.some((x) => tidy(s.text).includes(x)));
      result.nextSteps = { title: `From “${from.title.replace(NUMBER_PREFIX, "")}”`, text: trimSection(sentences.join(" ")), page: from.page ?? null, derived: true };
    }
  }
  const abstract = pick("abstract")[0];
  if (abstract) result.abstract = { title: "Abstract", text: trimSection(abstract.text) };
  return result;
}

// arXiv HTML from LaTeXML: <section class="ltx_section"> with <h2 class="ltx_title"> and nested subsections
export function parseArxivHtml(html, sourceLabel) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  // Math as its LaTeX source, otherwise MathML text comes out garbled
  doc.querySelectorAll("math").forEach((m) => m.replaceWith(doc.createTextNode(m.getAttribute("alttext") ? ` ${m.getAttribute("alttext")} ` : " ")));
  doc.querySelectorAll(".ltx_note, .ltx_bibliography, figure, table, .ltx_tag_section, .ltx_tag_subsection").forEach((n) => n.remove());

  const sections = [];
  const abstract = doc.querySelector(".ltx_abstract");
  if (abstract) sections.push({ title: "Abstract", text: [...abstract.querySelectorAll("p")].map((p) => p.textContent).join("\n") });

  doc.querySelectorAll("section.ltx_section, section.ltx_subsection, section.ltx_appendix").forEach((sec) => {
    const heading = sec.querySelector(":scope > .ltx_title");
    if (!heading) return;
    const own = [...sec.querySelectorAll(".ltx_p")].filter((p) => p.closest("section") === sec || sec.classList.contains("ltx_section")).map((p) => p.textContent);
    sections.push({ title: tidy(heading.textContent), text: own.join("\n") });
  });
  return summarize(sections, sourceLabel, "html");
}

// JATS XML (Europe PMC / PubMed Central)
export function parseJats(xml, sourceLabel) {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("Unreadable XML");
  const sections = [];
  const abstract = doc.querySelector("front abstract, abstract");
  if (abstract) sections.push({ title: "Abstract", text: abstract.textContent });
  doc.querySelectorAll("body sec").forEach((sec) => {
    const title = sec.querySelector(":scope > title");
    if (!title) return;
    // Bulleted lists (<list>) often carry the actual future-work items
    const paragraphs = [...sec.querySelectorAll(":scope > p, :scope > list, :scope > sec > p, :scope > sec > list")].map((p) =>
      p.tagName === "list" ? [...p.querySelectorAll("list-item")].map((li) => `• ${li.textContent.trim()}`).join("\n") : p.textContent
    );
    sections.push({ title: tidy(title.textContent), text: paragraphs.join("\n") });
  });
  return summarize(sections, sourceLabel, "jats");
}

// Rebuild text lines (with font size and page) from pdf.js text items
export async function pdfLines(pdf, maxPages) {
  const lines = [];
  const pages = Math.min(pdf.numPages, maxPages);
  for (let n = 1; n <= pages; n++) {
    const page = await pdf.getPage(n);
    const [x0, y0, x1, y1] = page.view;
    const mid = x0 + (x1 - x0) / 2;
    const content = await page.getTextContent();

    // Group items into rows by baseline
    const rows = [];
    for (const item of content.items) {
      if (!item.str || !item.str.trim()) continue;
      const y = item.transform[5];
      const size = Math.hypot(item.transform[2], item.transform[3]) || item.height;
      // Small caps and mixed sizes sit a little off the baseline, so tolerance grows with the bigger font
      let row = rows.find((r) => Math.abs(r.y - y) < Math.max(2, Math.max(r.size, size) * 0.5));
      if (!row) {
        row = { y, size, items: [] };
        rows.push(row);
      }
      row.size = Math.max(row.size, size);
      row.items.push({ x: item.transform[4], w: item.width, str: item.str, size, font: item.fontName });
    }

    // Two-column pages: text rarely crosses the middle, and many rows have text right of it
    rows.forEach((row) => row.items.sort((a, b) => a.x - b.x));
    const crossing = rows.filter((r) => r.items.some((it) => it.x < mid - 4 && it.x + it.w > mid + 4)).length;
    const rightRows = rows.filter((r) => r.items.some((it) => it.x >= mid - 10)).length;
    const twoColumn = rows.length > 10 && crossing / rows.length < 0.25 && rightRows / rows.length > 0.3;
    const side = (x) => (twoColumn && x >= mid - 10 ? 1 : 0);

    // Split rows at the column gutter (or any wide gap) so columns stay apart
    const segments = [];
    for (const row of rows) {
      let seg = null;
      for (const it of row.items) {
        const gap = seg ? it.x - seg.end : 0;
        if (!seg || gap > Math.max(12, it.size * 2.2) || side(it.x) !== seg.column) {
          seg = { y: row.y, start: it.x, end: it.x + it.w, column: side(it.x), items: [] };
          segments.push(seg);
        }
        seg.items.push(it);
        seg.end = Math.max(seg.end, it.x + it.w);
      }
    }
    segments.sort((a, b) => a.column - b.column || b.y - a.y || a.start - b.start);

    for (const sg of segments) {
      // Pieces that touch belong to one word (small caps, kerning); others get a space
      let joined = "";
      let prevEnd = null;
      for (const i of sg.items) {
        const touching = prevEnd !== null && i.x - prevEnd < i.size * 0.12;
        joined += (prevEnd === null || touching ? "" : " ") + i.str;
        prevEnd = i.x + i.w;
      }
      const text = tidy(joined);
      if (!text) continue;
      const fonts = {};
      let size = 0;
      sg.items.forEach((i) => {
        fonts[i.font] = (fonts[i.font] || 0) + i.str.length;
        size = Math.max(size, i.size);
      });
      const font = Object.keys(fonts).sort((a, b) => fonts[b] - fonts[a])[0];
      const fontFamily = content.styles[font]?.fontFamily || "";
      // top: 0 at the top edge of the page, 1 at the bottom
      const top = Math.min(1, Math.max(0, (y1 - sg.y) / (y1 - y0)));
      lines.push({ text, size, bold: /bold|black|heavy|semibold/i.test(fontFamily + font), font, page: n, top });
    }
  }
  return lines;
}

// Heading candidates: short lines like "5 Conclusion", "VI. FUTURE WORK", "Conclusions and Outlook"
const NUMBER_PREFIX = /^((\d{1,2}(\.\d{1,2}){0,2})|([IVX]{1,5})|([A-H]))[.)]?\s+/;
const NUMBERED = /^((\d{1,2}(\.\d{1,2}){0,2})|([IVX]{1,5})|([A-H]))[.)]?\s+[A-Z][\w\s,:&'’()-]{2,70}$/;
const KNOWN = /^(abstract|introduction|related work|background|methods?|methodology|results?|discussion|conclusions?|concluding remarks|summary|future work|limitations|outlook|references|bibliography|acknowledge?ments?|appendix)\b/i;

// Headings usually stand out by size, weight, capitals or a font of their own; many papers
// (ACM, Springer) set them at body size, so the separate font is often the only signal
function isHeading(line, body) {
  if (line.text.length > 90 || /[.,;]$/.test(line.text)) return false;
  const bigger = line.size > body.size * 1.08;
  // Once we know the heading font, figure labels and table headers in other fonts don't count
  const ownFont = body.headingFont ? line.font === body.headingFont : line.font !== body.font;
  const shouty = line.text === line.text.toUpperCase() && /[A-Z]{4}/.test(line.text);
  const standsOut = bigger || line.bold || shouty || ownFont;
  if (NUMBERED.test(line.text)) {
    const title = line.text.replace(NUMBER_PREFIX, "");
    return standsOut || KNOWN.test(title) || classify(title) !== "other";
  }
  const words = line.text.split(/\s+/).length;
  if ((KNOWN.test(line.text) || classify(line.text) !== "other") && words <= 6 && standsOut) return true;
  return false;
}

export async function parsePdf(data, sourceLabel, { maxPages = 60 } = {}) {
  const pdfjs = await loadPdfjs();
  const pdf = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const allLines = await pdfLines(pdf, maxPages);
  if (!allLines.length) throw new Error("This PDF has no extractable text (it may be scanned).");

  // Drop running headers, footers and page numbers: lines at the page edge that repeat across pages
  const atEdge = (l) => l.top < 0.11 || l.top > 0.89;
  const shape = (t) => t.replace(/\d+/g, "#").toLowerCase();
  const seenOn = {};
  allLines.filter(atEdge).forEach((l) => (seenOn[shape(l.text)] ||= new Set()).add(l.page));
  const lines = allLines.filter((l) => !(atEdge(l) && ((seenOn[shape(l.text)]?.size || 0) >= 3 || /^\d{1,4}$/.test(l.text))));

  // The most common size and font (by characters) are the body text
  const sizes = {};
  const fonts = {};
  lines.forEach((l) => {
    const k = l.size.toFixed(1);
    sizes[k] = (sizes[k] || 0) + l.text.length;
    fonts[l.font] = (fonts[l.font] || 0) + l.text.length;
  });
  const top = (counts) => Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  const body = { size: Number(top(sizes)), font: top(fonts) };

  // Learn the heading font from unmistakable headings like "1 Introduction" or "5. Conclusion"
  const headingFonts = {};
  lines.forEach((l) => {
    const numbered = NUMBERED.test(l.text) && KNOWN.test(l.text.replace(NUMBER_PREFIX, ""));
    const standalone = KNOWN.test(l.text) && l.text.split(/\s+/).length <= 3 && l.font !== body.font;
    if ((numbered || standalone) && l.font !== body.font) headingFonts[l.font] = (headingFonts[l.font] || 0) + 1;
  });
  if (Object.keys(headingFonts).length) body.headingFont = top(headingFonts);

  const sections = [];
  let current = null;
  let started = false;
  for (const line of lines) {
    // Numbered author affiliations sit above the abstract and look like headings
    const heading = isHeading(line, body) && (started || KNOWN.test(line.text.replace(NUMBER_PREFIX, "")) || line.page > 1);
    if (heading) started = true;
    if (heading) {
      current = { title: line.text, text: "", page: line.page, top: line.top };
      sections.push(current);
      continue;
    }
    // Abstracts often run on from the heading on the same line: "Abstract—We propose…"
    const inlineAbstract = !current && line.text.match(/^abstract[\s.:—–-]+(.{20,})/i);
    if (inlineAbstract) {
      current = { title: "Abstract", text: inlineAbstract[1], page: line.page };
      sections.push(current);
      continue;
    }
    if (!current) continue;
    // A word split across lines: "aug-" + "mentation"
    if (/[a-z]-$/.test(current.text) && /^[a-z]/.test(line.text)) current.text = current.text.slice(0, -1) + line.text;
    else current.text += " " + line.text;
  }
  const result = summarize(sections, sourceLabel, "pdf");
  result.pages = pdf.numPages;
  return result;
}

// Try each full-text option in order until one yields sections
export async function findSections(paper, onProgress = () => {}) {
  const errors = [];
  for (const candidate of paper.fulltext || []) {
    onProgress(`Reading ${candidate.label}…`);
    try {
      const res = await fetch(`/api/papers/fulltext?id=${encodeURIComponent(paper.id)}&index=${candidate.index}`, { credentials: "same-origin" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      let result;
      if (candidate.kind === "html") result = parseArxivHtml(await res.text(), candidate.label);
      else if (candidate.kind === "jats") result = parseJats(await res.text(), candidate.label);
      else result = await parsePdf(await res.arrayBuffer(), candidate.label);
      result.candidate = candidate.index;
      if (result.conclusion || result.nextSteps || result.outline.length > 3) return result;
      errors.push(`${candidate.label}: no sections found`);
    } catch (err) {
      errors.push(`${candidate.label}: ${err.message}`);
    }
  }
  return { error: errors.length ? errors : ["No open full text is available for this paper."], outline: [] };
}
