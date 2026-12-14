// Paper page: metadata from every source, parsed conclusion and next steps, Hugging Face and code links.
import { findSections, ocrPdf } from "/app/sections.js";

const K = window.Kowari;
const { el, icon } = K;
const main = document.querySelector(".paper-main");
const side = document.querySelector(".paper-side");
const requestedId = new URLSearchParams(location.search).get("id") || "";

const CACHE_PREFIX = "kowari:sections:v4:";
const readCache = (id) => {
  try {
    const hit = JSON.parse(localStorage.getItem(CACHE_PREFIX + id) || "null");
    return hit && Date.now() - hit.at < 7 * 86400000 ? hit.result : null;
  } catch { return null; }
};
const writeCache = (id, result) => {
  try { localStorage.setItem(CACHE_PREFIX + id, JSON.stringify({ at: Date.now(), result })); } catch {}
};

function section(title, children, extraClass) {
  return el("section", { class: "paper-section" + (extraClass ? " " + extraClass : "") }, [el("h2", { text: title }), ...children]);
}

// iconName "brand:github" shows that service's logo instead of an icon
function sideCard(title, iconName, children) {
  const mark = iconName.startsWith("brand:") ? K.brand(iconName.slice(6), 16) : icon(iconName);
  return el("section", { class: "side-card" }, [el("h3", { html: mark }, [title]), ...children]);
}

function externalLink(href, text, className) {
  return el("a", { href, text, target: "_blank", rel: "noopener noreferrer", class: className || null });
}

// Long sections start clamped with a toggle
function collapsible(text) {
  const p = el("p", { text, class: text.length > 900 ? "clamped" : null });
  if (text.length <= 900) return p;
  const toggle = el("button", { class: "link-btn", type: "button", text: "Show more" });
  toggle.addEventListener("click", () => {
    const open = p.classList.toggle("clamped");
    toggle.textContent = open ? "Show more" : "Show less";
  });
  return el("div", {}, [p, toggle]);
}

// Scanned PDF: offer OCR instead of failing
function renderOcrOffer(paper, result, box) {
  const status = el("p", { class: "muted" });
  const button = el("button", { class: "btn btn-accent btn-sm", type: "button", html: K.icon("spark") + "Read with OCR" });
  button.addEventListener("click", async () => {
    button.disabled = true;
    status.className = "muted loading-line";
    try {
      const res = await fetch(`/api/papers/fulltext?id=${encodeURIComponent(paper.id)}&index=${result.ocrCandidate.index}`, { credentials: "same-origin" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      const ocr = await ocrPdf(await res.arrayBuffer(), result.ocrCandidate.label, { onProgress: (msg) => (status.textContent = msg) });
      delete ocr.pageTexts;
      writeCache(paper.id, ocr);
      renderSections(paper, ocr, box);
    } catch (err) {
      status.className = "muted";
      status.textContent = err.message;
      button.disabled = false;
    }
  });
  box.replaceChildren(el("div", { class: "empty ocr-offer" }, [
    el("b", { text: "This PDF is a scanned image" }),
    el("span", { text: "It has no selectable text, so Kowari can't read its sections directly. Text recognition (OCR) can read it in your browser. The first run downloads about 15 MB, then each page takes a few seconds." }),
    button,
    status,
  ]));
}

function renderSections(paper, result, box) {
  box.replaceChildren();
  if (result.needsOcr) return renderOcrOffer(paper, result, box);
  if (result.error) {
    const links = (paper.fulltext || []).filter((f) => f.kind === "pdf").map((f) => el("a", { class: "btn btn-ghost btn-sm", href: f.url, target: "_blank", rel: "noopener noreferrer", text: `Open ${f.label}` }));
    box.appendChild(el("div", { class: "empty" }, [
      el("b", { text: "Couldn't read the full text" }),
      el("ul", { class: "error-list" }, result.error.map((e) => el("li", { text: e }))),
      links.length ? el("div", { class: "card-actions" }, links) : null,
    ]));
    return;
  }
  const readerLink = (page) => (page ? el("a", { class: "page-link", href: `/reader?id=${encodeURIComponent(paper.id)}&page=${page}`, text: `p. ${page}` }) : null);
  const block = (label, part, kindClass) => {
    if (!part) {
      return el("div", { class: `key-section missing ${kindClass}` }, [el("h3", { text: label }), el("p", { class: "muted", text: `No ${label.toLowerCase()} section found in this paper.` })]);
    }
    return el("div", { class: `key-section ${kindClass}` }, [
      el("div", { class: "key-head" }, [el("h3", { text: label }), el("span", { class: "muted", text: part.title }), readerLink(part.page)]),
      collapsible(part.text),
      part.derived ? el("p", { class: "hint", text: "This paper has no separate future-work section; these forward-looking sentences were found in its closing sections." }) : null,
      part.fallback ? el("p", { class: "hint", text: "This paper has no section called Conclusion, so this is its closing Discussion." }) : null,
    ]);
  };
  box.append(
    block("Conclusion", result.conclusion, "conclusion"),
    block("Next steps", result.nextSteps, "next"),
    el("p", { class: "hint", text: `Parsed from ${result.source}${result.pages ? ` (${result.pages} pages)` : ""}.${result.ocr ? " Recognised text can contain mistakes; check against the PDF." : ""}` })
  );
  if (result.outline && result.outline.length) {
    box.appendChild(el("details", { class: "outline" }, [
      el("summary", { text: `Paper outline (${result.outline.length} sections)` }),
      el("ol", {}, result.outline.map((o) => el("li", { class: `o-${o.type}` }, [o.title, o.page ? ` · p. ${o.page}` : ""]))),
    ]));
  }
}

async function loadSections(paper, box) {
  const cached = readCache(paper.id);
  if (cached) return renderSections(paper, cached, box);
  const status = el("p", { class: "muted loading-line", text: "Finding the full text…" });
  box.replaceChildren(status);
  const result = await findSections(paper, (msg) => (status.textContent = msg));
  if (!result.error && !result.needsOcr) writeCache(paper.id, result);
  renderSections(paper, result, box);
}

function render(data) {
  const { paper } = data;
  document.title = `${paper.title} | Kowari`;
  if (paper.id !== requestedId) history.replaceState(null, "", `/paper?id=${encodeURIComponent(paper.id)}`);
  const pdfs = paper.fulltext.filter((f) => f.kind === "pdf");
  const html = paper.fulltext.find((f) => f.kind === "html");

  const badges = (paper.sourceLabels || []).map((s) => el("span", { class: "src-badge", text: s }));
  if (paper.isOpenAccess) badges.unshift(el("span", { class: "src-badge oa", text: "Open access" }));

  const saveBtn = K.papers.saveButton(paper, data.saved);
  // Adding to a collection also saves the paper
  document.addEventListener("kowari:library-changed", () => K.papers.setSaveButton(saveBtn, true));
  const actions = [
    pdfs.length ? el("a", { class: "btn btn-accent btn-sm", href: `/reader?id=${encodeURIComponent(paper.id)}`, html: icon("book") + "Read paper" }) : null,
    html ? el("a", { class: "btn btn-ghost btn-sm", href: html.url, target: "_blank", rel: "noopener noreferrer", html: icon("doc") + "HTML version" }) : null,
    paper.url ? el("a", { class: "btn btn-ghost btn-sm", href: paper.url, target: "_blank", rel: "noopener noreferrer", html: icon("link") + "Source page" }) : null,
    saveBtn,
    K.papers.collectButton(paper),
  ];

  const summary = (paper.hf && paper.hf.aiSummary) || paper.tldr;
  const keywords = (paper.hf && paper.hf.keywords && paper.hf.keywords.length ? paper.hf.keywords : paper.keywords) || [];
  const sectionsBox = el("div", { class: "key-sections" });

  main.removeAttribute("aria-busy");
  // Optional parts are null when missing; replaceChildren would print them as "null"
  main.replaceChildren(...[
    el("a", { class: "back-link", href: "/research", html: icon("left") + "Research" }),
    el("h1", { class: "paper-h1", text: paper.title }),
    el("p", { class: "paper-meta", text: [paper.date || paper.year, paper.venue, paper.citations != null ? `${paper.citations.toLocaleString()} citations` : ""].filter(Boolean).join(" · ") }),
    el("p", { class: "paper-authors", text: K.papers.authorsLine(paper.authors, 12) }),
    el("div", { class: "badges" }, badges),
    el("div", { class: "paper-actions" }, actions),
    section("Abstract", [paper.abstract ? el("p", { class: "abstract-text", text: paper.abstract }) : el("p", { class: "muted", text: "No abstract is available from the sources." })]),
    summary ? el("details", { class: "tldr" }, [el("summary", { html: icon("spark") + "Show TL;DR" }), el("p", { text: summary }), el("p", { class: "hint", text: paper.hf && paper.hf.aiSummary ? "AI summary from Hugging Face Papers." : "TL;DR from Semantic Scholar." })]) : null,
    keywords.length ? section("Keywords", [el("div", { class: "tags" }, keywords.map((k) => el("a", { class: "tag", href: `/research?q=${encodeURIComponent(k)}`, text: k })))]) : null,
    section("Conclusion & next steps", [sectionsBox], "key-wrap"),
  ].filter(Boolean));

  // Sidebar
  const cards = [];
  if (paper.hf && (paper.hf.githubRepo || paper.hf.projectPage)) {
    cards.push(sideCard("Code", paper.hf.githubRepo ? "brand:github" : "code", [
      paper.hf.githubRepo ? el("a", { class: "side-row", href: paper.hf.githubRepo, target: "_blank", rel: "noopener noreferrer" }, [paper.hf.githubRepo.replace("https://github.com/", ""), paper.hf.githubStars != null ? el("span", { class: "muted", text: `★ ${paper.hf.githubStars.toLocaleString()}` }) : null]) : null,
      paper.hf.projectPage ? externalLink(paper.hf.projectPage, "Project page", "side-row") : null,
    ]));
  }
  if (paper.hf && paper.arxivId) {
    const counts = paper.hf.counts || {};
    const group = (label, kind, list, total) => el("div", { class: "hf-group" }, [
      el("div", { class: "side-row" }, [label, el("span", { class: "muted", text: String(total || 0) })]),
      // Datasets open inside Kowari; models and Spaces link to Hugging Face
      ...(list || []).slice(0, 3).map((r) => kind === "datasets/"
        ? el("a", { class: "hf-link", href: K.papers.datasetUrl(`huggingface:${r.id}`), text: r.id })
        : externalLink(`https://huggingface.co/${kind}${r.id}`, r.id, "hf-link")),
    ]);
    cards.push(sideCard("Hugging Face", "brand:huggingface", [
      group("Models", "", paper.hf.models, counts.models),
      group("Datasets", "datasets/", paper.hf.datasets, counts.datasets),
      group("Spaces", "spaces/", paper.hf.spaces, counts.spaces),
      paper.hf.upvotes ? el("p", { class: "muted", text: `▲ ${paper.hf.upvotes} upvotes` }) : null,
      externalLink(`https://huggingface.co/papers/${paper.arxivId}`, "View on Hugging Face →", "side-more"),
    ]));
  }
  cards.push(sideCard("Full text", "pdf", paper.fulltext.length
    ? paper.fulltext.map((f) => el("a", { class: "side-row", href: f.url, target: "_blank", rel: "noopener noreferrer" }, [f.label, el("span", { class: "muted", text: f.kind.toUpperCase() })]))
    : [el("p", { class: "muted", text: "No open-access full text found." })]));
  if (paper.related && paper.related.length) {
    cards.push(sideCard("Related papers", "book", paper.related.map((r) => el("a", { class: "related", href: K.papers.paperUrl(r.id) }, [
      el("b", { text: r.title }),
      el("span", { class: "muted", text: [r.year, r.citations != null ? `${r.citations} cites` : ""].filter(Boolean).join(" · ") }),
    ]))));
  }
  const bib = K.papers.bibtex(paper);
  cards.push(sideCard("Citation", "quote", [
    el("pre", { class: "bibtex", text: bib }),
    el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Copy BibTeX", onclick: () => navigator.clipboard.writeText(bib).then(() => K.toast("Citation copied")) }),
  ]));
  const ids = [
    paper.doi ? ["DOI", paper.doi, `https://doi.org/${paper.doi}`] : null,
    paper.arxivId ? ["arXiv", paper.arxivId, `https://arxiv.org/abs/${paper.arxivId}`] : null,
    paper.pmcid ? ["PMC", paper.pmcid, `https://europepmc.org/article/PMC/${paper.pmcid}`] : null,
    paper.openalexId ? ["OpenAlex", paper.openalexId, `https://openalex.org/${paper.openalexId}`] : null,
  ].filter(Boolean);
  if (ids.length) cards.push(sideCard("Identifiers", "link", ids.map(([k, v, href]) => el("a", { class: "side-row", href, target: "_blank", rel: "noopener noreferrer" }, [k, el("span", { class: "muted mono", text: v })]))));
  side.replaceChildren(...cards);

  loadSections(paper, sectionsBox);
}

(async () => {
  if (!requestedId) {
    main.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "No paper selected" }), el("a", { href: "/research", text: "Search for papers" })]));
    return;
  }
  try {
    render(await K.api(`/api/papers/paper?id=${encodeURIComponent(requestedId)}`));
  } catch (err) {
    main.removeAttribute("aria-busy");
    main.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Couldn't load this paper" }), err.message]));
  }
})();
