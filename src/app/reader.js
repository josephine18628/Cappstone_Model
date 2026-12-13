// In-app PDF reader (pdf.js): lazy page rendering, selectable text, search, and parsed key sections.
import { loadPdfjs, parsePdf } from "/app/sections.js";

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
}

// The current page is the first one whose bottom is below the top of the view
pagesEl.addEventListener("scroll", () => {
  const top = pagesEl.scrollTop + 60;
  const current = pageViews.find((v) => v.node.offsetTop + v.node.offsetHeight > top);
  if (current && document.activeElement !== pageInput) pageInput.value = String(current.number);
}, { passive: true });

function goTo(n) {
  n = Math.max(1, Math.min(pdf ? pdf.numPages : 1, Number(n) || 1));
  const view = pageViews[n - 1];
  if (view) view.node.scrollIntoView({ block: "start" });
  pageInput.value = String(n);
}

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
  if (!result || (!result.conclusion && !result.nextSteps && !result.outline.length)) {
    sectionsEl.append(el("p", { class: "muted", text: "We couldn't detect sections in this PDF." }));
    return;
  }
  const block = (label, part) => el("div", { class: "reader-key" }, [
    el("div", { class: "key-head" }, [el("h3", { text: label }), part && part.page ? el("button", { class: "page-link", type: "button", text: `p. ${part.page}`, onclick: () => goTo(part.page) }) : null]),
    el("p", { class: part ? "" : "muted", text: part ? part.text : `No ${label.toLowerCase()} section found.` }),
  ]);
  sectionsEl.append(block("Conclusion", result.conclusion), block("Next steps", result.nextSteps));
  if (result.outline.length) {
    sectionsEl.append(el("h3", { class: "outline-title", text: "Outline" }), el("ol", { class: "reader-outline" }, result.outline.map((o) =>
      el("li", {}, [o.page ? el("button", { type: "button", text: o.title, onclick: () => goTo(o.page) }) : el("span", { text: o.title })])
    )));
  }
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
  parsePdf(data, candidate.label).then(renderSections).catch(() => renderSections(null));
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
  setStatus("None of the PDF sources could be loaded. Try the original link.");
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
