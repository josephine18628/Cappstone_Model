// In-app PDF reader (pdf.js): lazy page rendering, selectable text, search, and parsed key sections.
import { loadPdfjs, parsePdf, ocrPdf } from "/app/sections.js";

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const paperId = params.get("id") || "";
const pagesEl = $(".reader-pages");
const pageInput = $(".page-input input");
const sectionsEl = $(".reader-sections");
const sourceSelect = $("[data-source]");

let pdf = null;
let scale = 1.2;
let pageViews = [];
let pageTexts = [];
let observer = null;

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "text") node.textContent = v;
    else if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  children.forEach((c) => c && node.append(c));
  return node;
}

async function api(path) {
  const res = await fetch(path, { credentials: "same-origin" });
  if (res.status === 401) location.replace("/login");
  return res;
}

function setStatus(text) {
  pagesEl.replaceChildren(el("p", { class: "reader-status", text }));
}

async function renderPage(view) {
  if (view.rendered) return;
  view.rendered = true;
  const pdfjs = await loadPdfjs();
  const page = await pdf.getPage(view.number);
  const viewport = page.getViewport({ scale });
  const ratio = window.devicePixelRatio || 1;
  const canvas = el("canvas");
  canvas.width = Math.floor(viewport.width * ratio);
  canvas.height = Math.floor(viewport.height * ratio);
  canvas.style.width = `${viewport.width}px`;
  canvas.style.height = `${viewport.height}px`;
  const textLayer = el("div", { class: "textLayer" });
  view.node.replaceChildren(canvas, textLayer);
  await page.render({ canvasContext: canvas.getContext("2d"), viewport, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : null }).promise;
  await new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: textLayer, viewport }).render();
  highlightHits(view);
}

async function layoutPages() {
  observer && observer.disconnect();
  pagesEl.replaceChildren();
  pageViews = [];
  const first = await pdf.getPage(1);
  const base = first.getViewport({ scale });
  for (let n = 1; n <= pdf.numPages; n++) {
    const node = el("div", { class: "pdf-page", "data-page": String(n) });
    node.style.width = `${base.width}px`;
    node.style.height = `${base.height}px`;
    node.style.setProperty("--scale-factor", String(scale));
    pagesEl.append(node);
    pageViews.push({ number: n, node, rendered: false });
  }
  observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      const view = pageViews[Number(entry.target.dataset.page) - 1];
      if (entry.isIntersecting) renderPage(view);
    });
  }, { root: pagesEl, rootMargin: "600px 0px" });
  pageViews.forEach((v) => observer.observe(v.node));
  $("[data-zoom]").textContent = `${Math.round(scale * 100 / 1.2)}%`;
  updateRail();
}

// The current page is the first one whose bottom is below the top of the view
pagesEl.addEventListener("scroll", () => {
  const top = pagesEl.scrollTop + 60;
  const current = pageViews.find((v) => v.node.offsetTop + v.node.offsetHeight > top);
  if (current && document.activeElement !== pageInput) pageInput.value = String(current.number);
  updateRail();
}, { passive: true });

// top: where on the page to land, 0 = top edge, 1 = bottom edge
function goTo(n, top = 0) {
  n = Math.max(1, Math.min(pdf ? pdf.numPages : 1, Number(n) || 1));
  const view = pageViews[n - 1];
  if (view) pagesEl.scrollTo({ top: view.node.offsetTop + top * view.node.offsetHeight - 24 });
  pageInput.value = String(n);
}

// Section rail: one tick per heading down the edge of the PDF, with a list of titles on hover
const rail = document.querySelector(".section-rail");
const railTicks = rail.querySelector(".rail-ticks");
const railMenu = rail.querySelector(".rail-menu");
let railItems = [];

function sectionOffset(item) {
  const view = pageViews[item.page - 1];
  return view ? view.node.offsetTop + item.top * view.node.offsetHeight : Infinity;
}

function setRailHover(index, on) {
  railItems[index]?.tick.classList.toggle("hover", on);
  railItems[index]?.row.classList.toggle("hover", on);
}

function buildRail(outline) {
  const sections = outline.filter((o) => o.page);
  railTicks.replaceChildren();
  railMenu.replaceChildren();
  railItems = [];
  if (sections.length < 2) {
    rail.hidden = true;
    return;
  }
  sections.forEach((section, index) => {
    const jump = () => goTo(section.page, section.top);
    // Only the first tick is a tab stop; focusing it opens the list of sections
    const tick = el("button", { type: "button", class: `rail-tick l${section.level}`, "aria-label": section.title, tabindex: index === 0 ? "0" : "-1", onclick: jump });
    const row = el("button", { type: "button", class: `rail-row l${section.level}`, text: section.title, onclick: jump });
    [tick, row].forEach((node) => {
      node.addEventListener("mouseenter", () => setRailHover(index, true));
      node.addEventListener("mouseleave", () => setRailHover(index, false));
    });
    railTicks.append(tick);
    railMenu.append(row);
    railItems.push({ section, tick, row });
  });
  rail.hidden = false;
  updateRail();
}

function updateRail() {
  if (!railItems.length) return;
  const position = pagesEl.scrollTop + 80;
  let active = 0;
  railItems.forEach((item, i) => {
    if (sectionOffset(item.section) <= position) active = i;
  });
  railItems.forEach((item, i) => {
    item.tick.classList.toggle("active", i === active);
    item.row.classList.toggle("active", i === active);
    item.row.setAttribute("aria-current", i === active ? "true" : "false");
  });
}

// When the list opens, bring the current section into view
rail.addEventListener("mouseenter", () => railMenu.querySelector(".active")?.scrollIntoView({ block: "center" }));
rail.addEventListener("focusin", () => railMenu.querySelector(".active")?.scrollIntoView({ block: "center" }));

// Search: find pages whose text contains the query, then highlight matches as pages render
let query = "";
let hits = [];
let hitIndex = -1;
function highlightHits(view) {
  const spans = view.node.querySelectorAll(".textLayer span");
  spans.forEach((s) => s.classList.toggle("hit", !!query && s.textContent.toLowerCase().includes(query)));
}

async function ensureTexts() {
  if (pageTexts.length) return;
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    pageTexts.push(content.items.map((i) => i.str).join(" ").toLowerCase());
  }
}

$(".reader-search").addEventListener("submit", async (event) => {
  event.preventDefault();
  const q = $(".reader-search input").value.trim().toLowerCase();
  if (!pdf) return;
  if (q !== query) {
    query = q;
    await ensureTexts();
    hits = q ? pageTexts.map((t, i) => (t.includes(q) ? i + 1 : 0)).filter(Boolean) : [];
    hitIndex = -1;
    pageViews.filter((v) => v.rendered).forEach(highlightHits);
  }
  $("[data-hits]").textContent = q ? (hits.length ? `${hitIndex + 2 > hits.length ? 1 : hitIndex + 2}/${hits.length} pages` : "No matches") : "";
  if (hits.length) {
    hitIndex = (hitIndex + 1) % hits.length;
    goTo(hits[hitIndex]);
  }
});

function renderSections(result) {
  sectionsEl.replaceChildren();
  buildRail(result ? result.outline : []);
  if (!result || (!result.conclusion && !result.nextSteps && !result.outline.length)) {
    sectionsEl.append(el("p", { class: "muted", text: "We couldn't detect sections in this PDF." }));
    return;
  }
  const block = (label, part) => el("div", { class: "reader-key" }, [
    el("div", { class: "key-head" }, [el("h3", { text: label }), part && part.page ? el("button", { class: "page-link", type: "button", text: `p. ${part.page}`, onclick: () => goTo(part.page, part.top || 0) }) : null]),
    el("p", { class: part ? "" : "muted", text: part ? part.text : `No ${label.toLowerCase()} section found.` }),
  ]);
  sectionsEl.append(block("Conclusion", result.conclusion), block("Next steps", result.nextSteps));
  if (result.outline.length) {
    sectionsEl.append(el("h3", { class: "outline-title", text: "Outline" }), el("ol", { class: "reader-outline" }, result.outline.map((o) =>
      el("li", { class: `l${o.level}` }, [o.page ? el("button", { type: "button", text: o.title, onclick: () => goTo(o.page, o.top) }) : el("span", { text: o.title })])
    )));
  }
}

// Scanned PDF: recognise the text so sections and search work
function offerOcr(data, candidate) {
  buildRail([]);
  const status = el("p", { class: "muted" });
  const button = el("button", { class: "btn btn-accent btn-sm", type: "button", text: "Read with OCR" });
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const result = await ocrPdf(data, candidate.label, { onProgress: (msg) => (status.textContent = msg) });
      pageTexts = result.pageTexts;
      renderSections(result);
      sectionsEl.prepend(el("p", { class: "hint", text: `Text recognised with OCR on ${result.ocrPages} of ${pdf.numPages} pages. It can contain mistakes.` }));
    } catch (err) {
      status.textContent = err.message;
      button.disabled = false;
    }
  });
  sectionsEl.replaceChildren(
    el("p", { text: "This PDF is a scanned image, so it has no text to search or select." }),
    el("p", { class: "muted", text: "Text recognition (OCR) can read it in your browser. The first run downloads about 15 MB, then each page takes a few seconds." }),
    button,
    status
  );
}

async function openCandidate(paper, candidate) {
  setStatus(`Loading ${candidate.label}…`);
  sectionsEl.replaceChildren(el("p", { class: "muted", text: "Reading the PDF…" }));
  $("[data-original]").href = candidate.url;
  const res = await api(`/api/papers/fulltext?id=${encodeURIComponent(paper.id)}&index=${candidate.index}`);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
  const data = await res.arrayBuffer();
  const pdfjs = await loadPdfjs();
  // pdf.js takes ownership of the buffer, so parse sections from a copy
  pdf = await pdfjs.getDocument({ data: data.slice(0), isEvalSupported: false }).promise;
  pageTexts = [];
  query = "";
  $("[data-total]").textContent = String(pdf.numPages);
  pageInput.max = String(pdf.numPages);
  await layoutPages();
  const startPage = Number(params.get("page"));
  if (startPage) requestAnimationFrame(() => goTo(startPage));
  parsePdf(data.slice(0), candidate.label).then(renderSections).catch((err) => {
    if (err.code === "NO_TEXT") offerOcr(data, candidate);
    else renderSections(null);
  });
}

async function init() {
  if (!paperId) return setStatus("No paper selected.");
  const res = await api(`/api/papers/paper?id=${encodeURIComponent(paperId)}`);
  if (!res.ok) return setStatus("Couldn't load this paper.");
  const { paper } = await res.json();
  document.title = `${paper.title} | Kowari reader`;
  $(".reader-title").textContent = paper.title;
  $("[data-back]").href = `/paper?id=${encodeURIComponent(paper.id)}`;

  const pdfs = paper.fulltext.filter((f) => f.kind === "pdf");
  if (!pdfs.length) {
    const html = paper.fulltext.find((f) => f.kind !== "pdf");
    setStatus(html ? "No PDF is available, but there's an HTML version." : "No open-access PDF is available for this paper.");
    if (html) pagesEl.append(el("a", { class: "btn btn-ghost", href: html.url, target: "_blank", rel: "noopener noreferrer", text: `Open ${html.label}` }));
    sectionsEl.replaceChildren(el("p", { class: "muted", text: "Nothing to read here yet." }));
    return;
  }
  if (pdfs.length > 1) {
    sourceSelect.hidden = false;
    pdfs.forEach((p) => sourceSelect.append(el("option", { value: String(p.index), text: p.label })));
    sourceSelect.addEventListener("change", () => {
      const chosen = pdfs.find((p) => String(p.index) === sourceSelect.value);
      openCandidate(paper, chosen).catch((err) => setStatus(err.message));
    });
  }
  // Use the first PDF that actually loads
  for (const candidate of pdfs) {
    try {
      sourceSelect.value = String(candidate.index);
      await openCandidate(paper, candidate);
      return;
    } catch (err) {
      setStatus(`${candidate.label}: ${err.message}`);
    }
  }
  setStatus("None of the PDF sources could be loaded here. Some sites only serve the PDF to a browser visiting them directly.");
  pagesEl.append(el("div", { class: "reader-links" }, pdfs.map((p) => el("a", { class: "btn btn-ghost btn-sm", href: p.url, target: "_blank", rel: "noopener noreferrer", text: `Open ${p.label}` }))));
  sectionsEl.replaceChildren(el("p", { class: "muted", text: "No PDF could be loaded, so there are no sections to show." }));
}

$("[data-prev]").addEventListener("click", () => goTo(Number(pageInput.value) - 1));
$("[data-next]").addEventListener("click", () => goTo(Number(pageInput.value) + 1));
pageInput.addEventListener("change", () => goTo(pageInput.value));
$("[data-zoom-in]").addEventListener("click", () => { if (!pdf) return; const p = pageInput.value; scale = Math.min(3, scale + 0.2); layoutPages().then(() => goTo(p)); });
$("[data-zoom-out]").addEventListener("click", () => { if (!pdf) return; const p = pageInput.value; scale = Math.max(0.6, scale - 0.2); layoutPages().then(() => goTo(p)); });
$("[data-panel]").addEventListener("click", (event) => {
  const open = document.querySelector(".reader").classList.toggle("panel-closed");
  event.currentTarget.setAttribute("aria-pressed", String(!open));
});
if (window.innerWidth < 900) document.querySelector(".reader").classList.add("panel-closed");

init().catch((err) => setStatus(err.message));
