// Document editor page, laid out like the Extend Word editor: a Word-style toolbar, page thumbnails,
// zoom, night page, read-only, comments and Word import/export, on top of Kowari's live shared editor
// (co-editing, automatic numbering and contents, history).
import { mountEditor, readState, renderPrintHtml, colorFor, computeOutline, exportDocx, icon } from "/app/editor/main.js?v=a8a9894uzhc";

const K = window.Kowari;
const { el } = K;
const docId = new URLSearchParams(location.search).get("id") || "";
const $ = (s, root = document) => root.querySelector(s);

const titleInput = $(".doc-title");
const statusEl = $(".doc-status");
const tools = $(".xd-tools");
const outlineList = $(".outline-list");
const thumbs = $(".xd-thumbs");
const wordsEl = $(".outline-words");
const peersEl = $(".peers");
const scroller = $(".doc-scroll");
const paper = $(".doc-paper");
const side = $(".xd-side");
const sideBody = $(".side-body");

let handle = null;
let doc = null;
let me = null;
let sidePanel = null; // "history" | "comments" | null

document.querySelectorAll("[data-icon]").forEach((node) => node.prepend(icon(node.dataset.icon)));

// ---------- Small floating input (links and images) instead of browser prompts ----------
function askUrl(label, onSubmit) {
  document.querySelector(".url-pop")?.remove();
  const input = el("input", { type: "url", placeholder: "https://…", "aria-label": label });
  const pop = el("form", { class: "url-pop", onsubmit: (e) => { e.preventDefault(); const v = input.value.trim(); pop.remove(); if (v) onSubmit(v); } }, [
    el("label", { text: label }), el("span", { class: "input" }, [input]),
    el("div", { class: "card-actions" }, [el("button", { class: "btn btn-primary btn-sm", type: "submit", text: "Add" }), el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Cancel", onclick: () => pop.remove() })]),
  ]);
  document.body.append(pop);
  input.focus();
}
const insertImage = () => askUrl("Image address", (src) => {
  if (!/^https?:\/\//i.test(src)) return K.toast("Use an image link that starts with https://");
  handle.editor.chain().focus().setImage({ src }).run();
});

// ---------- Toolbar ----------
const STYLES = [
  ["p", "Normal text"], ["h1", "Chapter heading"], ["h2", "Section heading"], ["h3", "Subsection"], ["h4", "Sub-subsection"],
  ["hf", "Front-matter heading"], ["figure", "Figure caption"], ["table", "Table caption"],
];
const FONTS = [
  ["", "Default font"], ["'Times New Roman', Tinos, serif", "Times New Roman"], ["Georgia, serif", "Georgia"], ["Arial, Helvetica, sans-serif", "Arial"],
  ["Calibri, Carlito, sans-serif", "Calibri"], ["Cambria, Caladea, serif", "Cambria"], ["'Courier New', monospace", "Courier New"], ["Verdana, sans-serif", "Verdana"],
];
const SIZES = ["", "8pt", "9pt", "10pt", "11pt", "12pt", "14pt", "16pt", "18pt", "20pt", "24pt", "28pt", "36pt"];
const SPACING = [["", "Spacing"], ["1", "1.0"], ["1.15", "1.15"], ["1.5", "1.5"], ["2", "2.0"]];
const COLORS = ["#000000", "#434343", "#666666", "#b42318", "#c4320a", "#b54708", "#027a48", "#175cd3", "#4928fd", "#9e165f"];
const HIGHLIGHTS = ["#fff3a0", "#ffd6a5", "#fdd5d5", "#d3f8df", "#d1e9ff", "#e9d7fe"];

function currentBlock(editor) {
  if (editor.isActive("heading")) {
    const { level, numbered } = editor.getAttributes("heading");
    return numbered === false && level === 1 ? "hf" : `h${level}`;
  }
  const kind = editor.getAttributes("paragraph").kind;
  return kind === "figure" || kind === "table" ? kind : "p";
}

function setBlock(editor, value) {
  const c = editor.chain().focus();
  if (value === "p") c.setParagraph().updateAttributes("paragraph", { kind: null }).run();
  else if (value === "hf") c.setHeading({ level: 1 }).updateAttributes("heading", { numbered: false }).run();
  else if (value === "figure" || value === "table") c.setParagraph().updateAttributes("paragraph", { kind: value, textAlign: "center" }).run();
  else c.setHeading({ level: Number(value.slice(1)) }).updateAttributes("heading", { numbered: true }).run();
}

function select(label, options, onChange, cls = "") {
  const s = el("select", { class: `xd-select ${cls}`, "aria-label": label, title: label }, options.map(([v, l]) => el("option", { value: v, text: l })));
  s.addEventListener("change", () => onChange(s.value));
  return s;
}

function palette(name, label, colors, onPick, onClear) {
  const wrap = el("span", { class: "xd-pop-wrap" });
  const swatch = el("span", { class: "xd-swatch" });
  const btn = el("button", { type: "button", class: "xd-icon", title: label, "aria-label": label, "aria-haspopup": "true" }, [icon(name), swatch]);
  const pop = el("div", { class: "xd-pop", hidden: true, role: "menu" }, [
    el("div", { class: "xd-colors" }, colors.map((c) => el("button", { type: "button", class: "xd-color", style: `background:${c}`, title: c, "aria-label": c, onclick: () => { onPick(c); pop.hidden = true; } }))),
    el("button", { type: "button", class: "xd-clear", text: "None", onclick: () => { onClear(); pop.hidden = true; } }),
  ]);
  btn.addEventListener("mousedown", (e) => e.preventDefault());
  btn.addEventListener("click", () => {
    document.querySelectorAll(".xd-pop").forEach((p) => p !== pop && (p.hidden = true));
    pop.hidden = !pop.hidden;
  });
  wrap.append(btn, pop);
  return { wrap, swatch };
}
document.addEventListener("click", (e) => {
  if (!e.target.closest(".xd-pop-wrap")) document.querySelectorAll(".xd-pop").forEach((p) => (p.hidden = true));
});

function buildToolbar() {
  const editor = handle.editor;
  const btn = (name, label, run, isActive) => {
    const b = el("button", { type: "button", class: "xd-icon", "aria-label": label, title: label }, [icon(name)]);
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", () => run(editor.chain().focus()));
    b._active = isActive;
    return b;
  };
  const sep = () => el("span", { class: "xd-sep" });

  const style = select("Paragraph style", STYLES, (v) => setBlock(editor, v), "wide");
  const font = select("Font", FONTS, (v) => (v ? editor.chain().focus().setFontFamily(v).run() : editor.chain().focus().unsetFontFamily().run()), "wide");
  const size = select("Font size", SIZES.map((s) => [s, s ? s.replace("pt", "") : "Size"]), (v) => (v ? editor.chain().focus().setFontSize(v).run() : editor.chain().focus().unsetFontSize().run()));
  const spacing = select("Line spacing", SPACING, (v) => (v ? editor.chain().focus().setLineHeight(v).run() : editor.chain().focus().unsetLineHeight().run()));
  const color = palette("color", "Text colour", COLORS, (c) => editor.chain().focus().setColor(c).run(), () => editor.chain().focus().unsetColor().run());
  const highlight = palette("highlight", "Highlight", HIGHLIGHTS, (c) => editor.chain().focus().setHighlight({ color: c }).run(), () => editor.chain().focus().unsetHighlight().run());

  const marks = [
    btn("bold", "Bold (Ctrl+B)", (c) => c.toggleBold().run(), () => editor.isActive("bold")),
    btn("italic", "Italic (Ctrl+I)", (c) => c.toggleItalic().run(), () => editor.isActive("italic")),
    btn("underline", "Underline (Ctrl+U)", (c) => c.toggleUnderline().run(), () => editor.isActive("underline")),
    btn("strike", "Strikethrough", (c) => c.toggleStrike().run(), () => editor.isActive("strike")),
    btn("sup", "Superscript", (c) => c.toggleSuperscript().run(), () => editor.isActive("superscript")),
    btn("sub", "Subscript", (c) => c.toggleSubscript().run(), () => editor.isActive("subscript")),
  ];
  const link = btn("link", "Link", () => {
    if (editor.isActive("link")) return editor.chain().focus().unsetLink().run();
    askUrl("Link address", (href) => editor.chain().focus().extendMarkRange("link").setLink({ href: /^https?:|^mailto:/i.test(href) ? href : `https://${href}` }).run());
  }, () => editor.isActive("link"));
  const aligns = [
    btn("left", "Align left", (c) => c.setTextAlign("left").run(), () => editor.isActive({ textAlign: "left" })),
    btn("center", "Centre", (c) => c.setTextAlign("center").run(), () => editor.isActive({ textAlign: "center" })),
    btn("right", "Align right", (c) => c.setTextAlign("right").run(), () => editor.isActive({ textAlign: "right" })),
    btn("justify", "Justify", (c) => c.setTextAlign("justify").run(), () => editor.isActive({ textAlign: "justify" })),
  ];
  const lists = [
    btn("bullets", "Bulleted list", (c) => c.toggleBulletList().run(), () => editor.isActive("bulletList")),
    btn("numbers", "Numbered list", (c) => c.toggleOrderedList().run(), () => editor.isActive("orderedList")),
    btn("quote", "Quote", (c) => c.toggleBlockquote().run(), () => editor.isActive("blockquote")),
  ];
  const inserts = [
    btn("table", "Insert table", (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()),
    btn("image", "Insert image from a link", () => insertImage()),
    btn("toc", "Insert table of contents", (c) => c.insertContent({ type: "tocBlock", attrs: { kind: "contents" } }).run()),
    btn("caption", "Figure caption", () => setBlock(editor, "figure")),
    btn("pagebreak", "Page break", (c) => c.insertContent({ type: "pageBreak" }).run()),
  ];
  const more = select("Insert", [["", "Insert…"], ["diagram", "Diagram…"], ["figures", "List of figures"], ["tables", "List of tables"], ["tablecap", "Table caption"], ["hr", "Divider"], ["code", "Code block"]], (v) => {
    more.value = "";
    const c = editor.chain().focus();
    if (v === "diagram") pickDiagram();
    else if (v === "figures" || v === "tables") c.insertContent({ type: "tocBlock", attrs: { kind: v } }).run();
    else if (v === "tablecap") setBlock(editor, "table");
    else if (v === "hr") c.setHorizontalRule().run();
    else if (v === "code") c.toggleCodeBlock().run();
  });
  const numbering = select("Heading numbering", [["none", "No numbering"], ["numeric", "1, 1.1, 1.1.1"], ["chapters", "Chapter 1, 1.1"]], (v) => handle.setMeta("numbering", v));
  const addComment = btn("addComment", "Comment on the selected text", () => startComment());

  const zoomOut = el("button", { type: "button", class: "xd-icon", "aria-label": "Zoom out", title: "Zoom out" }, [icon("minus")]);
  const zoomLabel = el("button", { type: "button", class: "xd-zoom", title: "Reset zoom", text: "100%" });
  const zoomIn = el("button", { type: "button", class: "xd-icon", "aria-label": "Zoom in", title: "Zoom in" }, [icon("plus")]);
  let zoom = 100;
  const setZoom = (z) => {
    zoom = Math.min(200, Math.max(50, z));
    paper.style.zoom = zoom / 100;
    zoomLabel.textContent = `${zoom}%`;
  };
  zoomOut.addEventListener("click", () => setZoom(zoom - 10));
  zoomIn.addEventListener("click", () => setZoom(zoom + 10));
  zoomLabel.addEventListener("click", () => setZoom(100));

  tools.replaceChildren(
    btn("undo", "Undo (Ctrl+Z)", (c) => c.undo().run()), btn("redo", "Redo (Ctrl+Shift+Z)", (c) => c.redo().run()), sep(),
    style, font, size, spacing, sep(),
    ...marks, sep(), color.wrap, highlight.wrap, link, sep(),
    ...aligns, sep(), ...lists, sep(), ...inserts, more, numbering,
  );
  // Zoom and "add comment" sit in the top row, as in the Extend editor
  const theme = $("[data-action=theme]");
  theme.before(zoomOut, zoomLabel, zoomIn, el("span", { class: "xd-sep" }));
  $("[data-toggle=comments]").before(addComment);

  const all = [...marks, link, ...aligns, ...lists];
  const refresh = () => {
    style.value = currentBlock(editor);
    const ts = editor.getAttributes("textStyle");
    font.value = FONTS.some(([v]) => v === ts.fontFamily) ? ts.fontFamily : "";
    size.value = SIZES.includes(ts.fontSize) ? ts.fontSize : "";
    spacing.value = SPACING.some(([v]) => v === String(ts.lineHeight || "")) ? String(ts.lineHeight || "") : "";
    color.swatch.style.background = ts.color || "transparent";
    highlight.swatch.style.background = editor.getAttributes("highlight").color || (editor.isActive("highlight") ? HIGHLIGHTS[0] : "transparent");
    all.forEach((b) => b._active && b.classList.toggle("on", b._active()));
  };
  editor.on("selectionUpdate", refresh);
  editor.on("transaction", refresh);
  return { numbering, setZoom };
}

// ---------- Pages: page thumbnails, page count and the current page ----------
function segments() {
  const pm = $(".doc-editor .ProseMirror");
  const groups = [[]];
  if (!pm) return groups;
  for (const child of pm.children) {
    if (child.matches("[data-page-break], .page-break")) groups.push([]);
    else groups[groups.length - 1].push(child);
  }
  return groups;
}

let thumbTimer = null;
function scheduleThumbs() {
  clearTimeout(thumbTimer);
  thumbTimer = setTimeout(renderThumbs, 500);
}
function renderThumbs() {
  const groups = segments();
  $("[data-page-count]").textContent = groups.length;
  if ($(".xd-rail").hidden || thumbs.hidden) return markCurrentPage();
  const night = paper.classList.contains("night");
  thumbs.replaceChildren(...groups.map((nodes, i) => {
    const sheet = el("div", { class: `thumb-sheet${paper.classList.contains("ashesi") ? " ashesi" : ""}${night ? " night" : ""}` });
    const inner = el("div", { class: "thumb-inner ProseMirror" });
    for (const node of nodes) {
      const copy = node.cloneNode(true);
      copy.removeAttribute("id");
      copy.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
      copy.querySelectorAll("[contenteditable]").forEach((n) => n.removeAttribute("contenteditable"));
      inner.append(copy);
    }
    sheet.append(inner);
    return el("button", { type: "button", class: "thumb", "data-page": i + 1, "aria-label": `Page ${i + 1}`, onclick: () => {
      const first = nodes[0];
      if (first) scroller.scrollTo({ top: scroller.scrollTop + first.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 40, behavior: "smooth" });
    } }, [sheet, el("span", { text: String(i + 1) })]);
  }));
  markCurrentPage();
}
function markCurrentPage() {
  const breaks = [...document.querySelectorAll(".doc-editor .ProseMirror > .page-break, .doc-editor .ProseMirror > [data-page-break]")];
  const top = scroller.getBoundingClientRect().top + 120;
  const page = breaks.filter((b) => b.getBoundingClientRect().top < top).length + 1;
  $("[data-page-now]").textContent = page;
  thumbs.querySelectorAll(".thumb").forEach((t) => t.classList.toggle("on", Number(t.dataset.page) === page));
}
scroller.addEventListener("scroll", () => requestAnimationFrame(markCurrentPage), { passive: true });

// ---------- Outline, presence, status ----------
function renderOutline(outline) {
  outlineList.replaceChildren(...outline.headings.filter((h) => h.text.trim()).map((h) =>
    el("a", { href: `#s-${h.uid}`, class: `ol-l${h.level}`, onclick: (e) => { e.preventDefault(); handle.jump(h.uid); } }, [h.label ? el("span", { class: "ol-num", text: h.label }) : null, h.text])
  ));
  if (!outline.headings.length) outlineList.replaceChildren(el("p", { class: "muted small", text: "Headings you add appear here." }));
}

function renderPeers(peers) {
  const seen = new Set();
  const unique = peers.filter((p) => !seen.has(p.id) && seen.add(p.id));
  peersEl.replaceChildren(...unique.slice(0, 5).map((p) => {
    const a = K.avatarEl(p.avatar, p.name, "sm peer");
    a.style.boxShadow = `0 0 0 2px var(--fu-surface), 0 0 0 4px ${p.color}`;
    a.title = `${p.name} is here`;
    return a;
  }));
  if (unique.length > 5) peersEl.append(el("span", { class: "avatar sm peer more", text: `+${unique.length - 5}` }));
}

const STATUS = { connecting: "Connecting…", connected: "Connected", synced: "All changes saved", disconnected: "Offline: changes will sync when you're back" };
function setStatus(s) {
  statusEl.textContent = STATUS[s] || s;
  statusEl.dataset.state = s;
}

function countWords() {
  const text = handle.editor.state.doc.textBetween(0, handle.editor.state.doc.content.size, " ", " ");
  const n = (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
  wordsEl.textContent = `${n.toLocaleString()} words`;
}

// ---------- Side panel: history or comments ----------
const timeFmt = (ms) => new Date(ms).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function openSide(panel) {
  sidePanel = sidePanel === panel ? null : panel;
  side.hidden = !sidePanel;
  document.querySelectorAll("[data-toggle=history], [data-toggle=comments]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.toggle === sidePanel)));
  $("[data-save-version]").hidden = sidePanel !== "history";
  $("[data-side-title]").textContent = sidePanel === "comments" ? "Comments" : "History";
  if (sidePanel === "history") loadHistory();
  if (sidePanel === "comments") renderComments();
}
$("[data-close-side]").addEventListener("click", () => openSide(null));

const loadVersion = (id) =>
  fetch(`/api/documents/${encodeURIComponent(docId)}/state?version=${id}`, { credentials: "same-origin" })
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("Couldn't load this version"))))
    .then((buf) => readState(new Uint8Array(buf)));

function preview(version) {
  const overlay = el("div", { class: "modal-backdrop" });
  const body = el("div", { class: "version-preview print-doc" + (doc.template === "ashesi" ? " ashesi" : "") }, [el("p", { class: "muted", text: "Loading version…" })]);
  const close = () => overlay.remove();
  overlay.append(el("div", { class: "modal version-modal", role: "dialog", "aria-modal": "true", "aria-label": "Version preview" }, [
    el("div", { class: "modal-head" }, [
      el("div", {}, [el("h2", { text: version.label }), el("p", { class: "muted", text: `${timeFmt(version.created_at)} · ${version.words.toLocaleString()} words` })]),
      el("div", { class: "card-actions" }, [
        el("button", { class: "btn btn-primary btn-sm", type: "button", text: "Restore this version", onclick: () => restore(version, close) }),
        el("button", { class: "icon-btn", type: "button", "aria-label": "Close", html: K.icon("x"), onclick: close }),
      ]),
    ]),
    body,
  ]));
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  document.body.append(overlay);
  loadVersion(version.id)
    .then((state) => { body.innerHTML = renderPrintHtml(state); })
    .catch((err) => body.replaceChildren(el("p", { class: "muted", text: err.message })));
}

// The server saves the current text as a version first; then the old content is applied
// here as an ordinary edit, so it syncs to everyone who has the document open
async function restore(version, done) {
  try {
    const state = await loadVersion(version.id);
    await K.api(`/api/documents/${encodeURIComponent(docId)}/restore`, { method: "POST", body: { version: version.id } });
    handle.editor.commands.setContent(state.json);
    for (const key of ["numbering", "style", "cover", "title"]) if (state.meta[key] !== undefined) handle.setMeta(key, state.meta[key]);
    K.toast("Version restored. The text before it was saved as a version.");
    done && done();
    loadHistory();
  } catch (err) {
    K.toast(err.message);
  }
}

async function loadHistory() {
  try {
    const data = await K.api(`/api/documents/${encodeURIComponent(docId)}/history`);
    if (sidePanel !== "history") return;
    const sessions = data.sessions.map((s) => {
      const delta = s.words_after != null && s.words_before != null ? s.words_after - s.words_before : null;
      const detail = s.note ? s.note : `${s.edits.toLocaleString()} edit${s.edits === 1 ? "" : "s"}${delta ? ` · ${delta > 0 ? "+" : ""}${delta.toLocaleString()} words` : ""}`;
      return el("li", { class: "hist-item" }, [
        el("span", { class: "hist-dot", style: `background:${colorFor(s.user_id)}` }),
        el("div", {}, [el("b", { text: s.user_name }), el("span", { class: "muted small", text: `${timeFmt(s.started_at)}${s.ended_at - s.started_at > 60000 ? ` – ${new Date(s.ended_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}` : ""}` }), el("span", { class: "small", text: detail })]),
      ]);
    });
    const versions = data.versions.map((v) =>
      el("li", { class: "hist-item version" }, [
        el("span", { class: "hist-dot v" }),
        el("div", {}, [
          el("b", { text: v.label }),
          el("span", { class: "muted small", text: `${timeFmt(v.created_at)} · ${v.words.toLocaleString()} words${v.authors.length ? ` · ${v.authors.join(", ")}` : ""}` }),
          el("div", { class: "card-actions" }, [el("button", { class: "xd-btn sm", type: "button", text: "Preview", onclick: () => preview(v) })]),
        ]),
      ])
    );
    sideBody.replaceChildren(
      el("p", { class: "hist-title", text: "Who edited" }),
      sessions.length ? el("ol", { class: "hist-list" }, sessions) : el("p", { class: "muted small", text: "No edits yet." }),
      el("p", { class: "hist-title", text: "Versions" }),
      versions.length ? el("ol", { class: "hist-list" }, versions) : el("p", { class: "muted small", text: "Versions are saved automatically after a few minutes without edits, or press Save version." })
    );
  } catch (err) {
    sideBody.replaceChildren(el("p", { class: "muted small", text: err.message }));
  }
}

// ---------- Comments ----------
let draftQuote = null;
function startComment() {
  const { from, to, empty } = handle.editor.state.selection;
  if (empty) return K.toast("Select some text to comment on.");
  draftQuote = handle.editor.state.doc.textBetween(from, to, " ").slice(0, 200);
  if (sidePanel !== "comments") openSide("comments");
  else renderComments();
  setTimeout(() => $(".comment-draft textarea")?.focus(), 0);
}

function composer(placeholder, onSend, onCancel) {
  const area = el("textarea", { rows: 2, placeholder, "aria-label": placeholder });
  const form = el("form", { class: "comment-form" }, [area, el("div", { class: "card-actions" }, [
    el("button", { class: "xd-btn sm primary", type: "submit", text: "Comment" }),
    onCancel ? el("button", { class: "xd-btn sm", type: "button", text: "Cancel", onclick: onCancel }) : null,
  ])]);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = area.value;
    if (!text.trim()) return;
    area.value = ""; // cleared first, so the re-render isn't held back as "still typing"
    area.blur();
    onSend(text);
  });
  area.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) form.requestSubmit(); });
  return form;
}

let activeComment = null;
function renderComments() {
  if (sidePanel !== "comments" || !handle) return;
  // Don't wipe a reply someone is typing when another person's change arrives
  if (sideBody.contains(document.activeElement) && document.activeElement.tagName === "TEXTAREA" && document.activeElement.value) return;
  const list = handle.comments.list();
  const open = list.filter((c) => !c.resolved);
  const resolved = list.filter((c) => c.resolved);
  const children = [];
  if (draftQuote !== null) {
    children.push(el("div", { class: "comment-card comment-draft" }, [
      el("p", { class: "comment-quote", text: draftQuote }),
      composer("Add a comment…", (text) => { draftQuote = null; handle.comments.add(text); renderComments(); }, () => { draftQuote = null; renderComments(); }),
    ]));
  }
  const card = (c) => el("div", { class: `comment-card${c.resolved ? " resolved" : ""}${activeComment === c.id ? " active" : ""}`, onclick: (e) => { if (!e.target.closest("button, textarea, form")) { activeComment = c.id; handle.comments.focus(c.id); renderComments(); } } }, [
    el("p", { class: "comment-quote", text: c.quote }),
    el("div", { class: "comment-head" }, [el("span", { class: "hist-dot", style: `background:${colorFor(c.by)}` }), el("b", { text: c.name }), el("span", { class: "muted small", text: timeFmt(c.at) })]),
    el("p", { class: "comment-text", text: c.text }),
    ...c.replies.map((r) => el("div", { class: "comment-reply" }, [el("div", { class: "comment-head" }, [el("span", { class: "hist-dot", style: `background:${colorFor(r.by)}` }), el("b", { text: r.name }), el("span", { class: "muted small", text: timeFmt(r.at) })]), el("p", { class: "comment-text", text: r.text })])),
    c.resolved ? el("p", { class: "muted small", text: `Resolved${c.resolvedBy ? ` by ${c.resolvedBy}` : ""}` }) : composer("Reply…", (text) => handle.comments.reply(c.id, text)),
    el("div", { class: "card-actions" }, [
      el("button", { class: "xd-btn sm", type: "button", text: c.resolved ? "Reopen" : "Resolve", onclick: () => handle.comments.resolve(c.id, !c.resolved) }),
      c.by === me.id || doc.role === "owner" ? el("button", { class: "xd-btn sm danger", type: "button", text: "Delete", onclick: () => handle.comments.remove(c.id) }) : null,
    ]),
  ]);
  children.push(...open.map(card));
  if (!open.length && draftQuote === null) children.push(el("p", { class: "muted small", text: "No open comments. Select text and press the comment button to start one." }));
  if (resolved.length) children.push(el("details", { class: "comment-resolved" }, [el("summary", { text: `${resolved.length} resolved` }), ...resolved.map(card)]));
  sideBody.replaceChildren(...children);
  markComments();
}

// Resolved threads stop highlighting the text; the selected thread stands out
function markComments() {
  if (!handle) return;
  const resolvedIds = new Set(handle.comments.list().filter((c) => c.resolved).map((c) => c.id));
  document.querySelectorAll(".doc-editor [data-comment]").forEach((m) => {
    m.classList.toggle("resolved", resolvedIds.has(m.dataset.comment));
    m.classList.toggle("active", m.dataset.comment === activeComment);
  });
}

// Clicking commented text opens its thread
$(".doc-editor").addEventListener("click", (e) => {
  const mark = e.target.closest("[data-comment]");
  if (!mark) return;
  activeComment = mark.dataset.comment;
  if (sidePanel !== "comments") openSide("comments");
  else renderComments();
});

// ---------- Diagrams (from Resources) ----------
// Added as a self-contained image with a numbered figure caption, so everyone who can open the
// document sees it, and it prints and exports with the rest of the document
async function insertDiagram(id, atEnd) {
  const [info, svgRes] = await Promise.all([
    K.api(`/api/diagrams/${encodeURIComponent(id)}`),
    fetch(`/api/diagrams/${encodeURIComponent(id)}/svg`, { credentials: "same-origin" }),
  ]);
  if (!svgRes.ok) throw new Error("This diagram hasn't been drawn yet.");
  const bytes = new TextEncoder().encode(await svgRes.text());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const src = `data:image/svg+xml;base64,${btoa(binary)}`;
  const title = info.diagram.title;
  const content = [
    { type: "image", attrs: { src, alt: title, title } },
    { type: "paragraph", attrs: { kind: "figure", textAlign: "center" }, content: [{ type: "text", text: title }] },
  ];
  const chain = handle.editor.chain();
  (atEnd ? chain.focus("end") : chain.focus()).insertContent(content).run();
  K.toast(`Added “${title}”`);
}

async function pickDiagram() {
  const overlay = el("div", { class: "modal-backdrop" });
  const list = el("div", { class: "picker-list" }, [el("p", { class: "muted small", text: "Loading diagrams…" })]);
  const close = () => overlay.remove();
  overlay.append(el("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": "Insert a diagram" }, [
    el("div", { class: "modal-head" }, [el("div", {}, [el("h2", { text: "Insert a diagram" }), el("p", { class: "muted", text: "Diagrams you've made in Resources." })]),
      el("button", { class: "icon-btn", type: "button", "aria-label": "Close", html: K.icon("x"), onclick: close })]),
    list,
    el("div", { class: "card-actions" }, [el("a", { class: "btn btn-ghost btn-sm", href: "/resources", target: "_blank", rel: "noopener", text: "Make a new diagram" })]),
  ]));
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  document.body.append(overlay);
  try {
    const data = await K.api("/api/diagrams");
    const ready = data.diagrams.filter((d) => d.hasPreview);
    list.replaceChildren(...(ready.length ? ready.map((d) => el("button", { type: "button", class: "picker-item", onclick: async () => {
      close();
      try { await insertDiagram(d.id, false); } catch (err) { K.toast(err.message); }
    } }, [
      el("img", { class: "picker-thumb", src: `/api/diagrams/${encodeURIComponent(d.id)}/svg?v=${d.updatedAt}`, alt: "", loading: "lazy" }),
      el("span", { class: "doc-text" }, [el("b", { text: d.title }), el("span", { class: "muted", text: `${data.types[d.type] || d.type}${d.projectTitle ? ` · ${d.projectTitle}` : ""}` })]),
    ])) : [el("p", { class: "muted small", text: "No diagrams yet. Make one in Resources." })]));
  } catch (err) {
    list.replaceChildren(el("p", { class: "muted small", text: err.message }));
  }
}

// ---------- Word import / export ----------
async function downloadDocx() {
  try {
    K.toast("Preparing the Word file…");
    const editor = handle.editor;
    const meta = { ...handle.meta.toJSON(), title: titleInput.value };
    const blob = await exportDocx({ json: editor.getJSON(), meta, outline: computeOutline(editor.state.doc, meta.numbering || "none") });
    const a = el("a", { href: URL.createObjectURL(blob), download: `${(titleInput.value || "Document").replace(/[\\/:*?"<>|]+/g, " ").trim()}.docx` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch (err) {
    K.toast(`Couldn't create the Word file: ${err.message}`);
  }
}

function importDocx(file) {
  if (!/\.docx$/i.test(file.name)) return K.toast("Choose a Word file (.docx).");
  // In-page confirmation instead of window.confirm
  document.querySelector(".xd-confirm")?.remove();
  const bar = el("div", { class: "confirm-bar xd-confirm" }, [
    el("span", { text: `Replace this document's content with “${file.name}”? The current text is saved as a version first.` }),
    el("button", { class: "btn btn-sm btn-primary", type: "button", text: "Replace", onclick: async () => {
      bar.remove();
      try {
        await K.api(`/api/documents/${encodeURIComponent(docId)}/history`, { method: "POST", body: { label: `Before importing ${file.name}`.slice(0, 80) } });
        const messages = await handle.importDocx(await file.arrayBuffer());
        K.toast(messages.length ? "Imported. Some Word features were simplified." : "Imported.");
      } catch (err) {
        K.toast(`Couldn't import: ${err.message}`);
      }
    } }),
    el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Cancel", onclick: () => bar.remove() }),
  ]);
  $(".xd-body").before(bar);
}

// ---------- Wiring ----------
document.querySelector("[data-toggle=history]").addEventListener("click", () => openSide("history"));
document.querySelector("[data-toggle=comments]").addEventListener("click", () => openSide("comments"));
document.querySelector("[data-toggle=rail]").addEventListener("click", (e) => {
  const rail = $(".xd-rail");
  rail.hidden = !rail.hidden;
  e.currentTarget.setAttribute("aria-pressed", String(!rail.hidden));
  if (!rail.hidden) renderThumbs();
});
document.querySelectorAll("[data-tab]").forEach((tab) => tab.addEventListener("click", () => {
  document.querySelectorAll("[data-tab]").forEach((t) => t.setAttribute("aria-selected", String(t === tab)));
  thumbs.hidden = tab.dataset.tab !== "pages";
  outlineList.hidden = tab.dataset.tab !== "outline";
  if (!thumbs.hidden) renderThumbs();
}));
if (window.innerWidth < 1100) {
  $(".xd-rail").hidden = true;
  document.querySelector("[data-toggle=rail]").setAttribute("aria-pressed", "false");
}
document.querySelector("[data-action=theme]").addEventListener("click", (e) => {
  const night = paper.classList.toggle("night");
  e.currentTarget.setAttribute("aria-pressed", String(night));
  e.currentTarget.replaceChildren(icon(night ? "sun" : "moon"));
  e.currentTarget.title = night ? "Day page" : "Night page";
  renderThumbs();
});
document.querySelector("[data-action=readonly]").addEventListener("click", (e) => {
  const readOnly = handle.editor.isEditable;
  handle.editor.setEditable(!readOnly);
  e.currentTarget.setAttribute("aria-pressed", String(readOnly));
  tools.classList.toggle("disabled", readOnly);
  K.toast(readOnly ? "Read-only: editing is off for you" : "Editing is on");
});
document.querySelector("[data-action=docx]").addEventListener("click", downloadDocx);
document.querySelector("[data-import]").addEventListener("change", (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (file) importDocx(file);
});

$("[data-save-version]").addEventListener("click", async () => {
  try {
    await K.api(`/api/documents/${encodeURIComponent(docId)}/history`, { method: "POST", body: { label: "Saved manually" } });
    K.toast("Version saved");
    loadHistory();
  } catch (err) {
    K.toast(err.message);
  }
});

let titleTimer;
titleInput.addEventListener("input", () => {
  clearTimeout(titleTimer);
  const value = titleInput.value;
  handle && handle.setMeta("title", value);
  document.title = `${value || "Untitled"} | Kowari`;
  titleTimer = setTimeout(() => K.api(`/api/documents/${encodeURIComponent(docId)}`, { method: "PATCH", body: { title: value } }).catch(() => {}), 800);
});

// Keep "last edited" fresh in the documents list without writing on every keystroke
let touchTimer = null;
function touch() {
  if (touchTimer) return;
  touchTimer = setTimeout(() => {
    touchTimer = null;
    K.api(`/api/documents/${encodeURIComponent(docId)}`, { method: "PATCH", body: {} }).catch(() => {});
  }, 30000);
}

async function init() {
  if (!docId) return paper.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "No document selected" }), el("a", { href: "/documents", text: "Go to Documents" })]));
  const [user, data] = await Promise.all([K.user, K.api(`/api/documents/${encodeURIComponent(docId)}`)]);
  me = user;
  doc = data.document;
  // LaTeX projects open in the LaTeX editor
  if (String(doc.template).startsWith("latex-")) return location.replace(`/tex?id=${encodeURIComponent(docId)}`);
  if (doc.template === "sheet" || String(doc.template).startsWith("sheet-")) return location.replace(`/sheet?id=${encodeURIComponent(docId)}`);
  titleInput.value = doc.title;
  document.title = `${doc.title} | Kowari`;
  $("[data-export]").href = `/doc-print?id=${encodeURIComponent(docId)}`;
  if (doc.template === "ashesi") paper.classList.add("ashesi");

  let controls = null;
  handle = mountEditor({
    element: $(".doc-editor"),
    docId,
    user,
    template: doc.template,
    seed: doc.seed,
    ownerName: doc.ownerName,
    onStatus: setStatus,
    onOutline: (o) => { renderOutline(o); handle && countWords(); scheduleThumbs(); },
    onPeers: renderPeers,
    onImage: insertImage,
    onMeta: (meta) => {
      if (controls) controls.numbering.value = meta.numbering || "none";
      paper.classList.toggle("ashesi", meta.style === "ashesi" || doc.template === "ashesi");
      if (meta.title && document.activeElement !== titleInput && meta.title !== titleInput.value) {
        titleInput.value = meta.title;
        document.title = `${meta.title} | Kowari`;
      }
    },
  });
  controls = buildToolbar();
  controls.numbering.value = handle.meta.get("numbering") || "none";
  handle.comments.map.observe(() => (sidePanel === "comments" ? renderComments() : markComments()));
  handle.editor.on("update", ({ transaction }) => {
    countWords();
    scheduleThumbs();
    markComments();
    if (!transaction.getMeta("y-sync$")) touch();
  });
  countWords();
  scheduleThumbs();

  // Opened from a diagram's "Add to document": add it at the end once the document has synced
  const diagramId = new URLSearchParams(location.search).get("insertDiagram");
  if (diagramId) {
    history.replaceState(null, "", `/doc?id=${encodeURIComponent(docId)}`);
    const add = () => insertDiagram(diagramId, true).catch((err) => K.toast(err.message));
    if (handle.provider.synced) add();
    else {
      const onSync = (ok) => {
        if (!ok) return;
        handle.provider.off("sync", onSync);
        add();
      };
      handle.provider.on("sync", onSync);
    }
  }

  // Opened from a Word file's "Co-edit live": bring its content in once the document has synced
  const importId = new URLSearchParams(location.search).get("import");
  if (importId) {
    history.replaceState(null, "", `/doc?id=${encodeURIComponent(docId)}`);
    const run = async () => {
      try {
        const res = await fetch(`/api/files/${encodeURIComponent(importId)}?download=1`, { credentials: "same-origin" });
        if (!res.ok) throw new Error("Couldn't read the Word file.");
        await handle.importDocx(await res.arrayBuffer());
        K.toast("Word file imported. Everyone you share this with can now edit it live.");
      } catch (err) {
        K.toast(err.message);
      }
    };
    if (handle.provider.synced) run();
    else {
      const onSync = (ok) => {
        if (!ok) return;
        handle.provider.off("sync", onSync);
        run();
      };
      handle.provider.on("sync", onSync);
    }
  }
}

init().catch((err) => paper.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Couldn't open this document" }), err.message])));
