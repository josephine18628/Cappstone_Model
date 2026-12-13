// Document editor page: toolbar, outline, presence, history and PDF export around the shared editor.
import { mountEditor, readState, renderPrintHtml, colorFor } from "/app/editor.bundle.js";

const K = window.Kowari;
const { el, icon } = K;
const docId = new URLSearchParams(location.search).get("id") || "";
const $ = (s) => document.querySelector(s);

const titleInput = $(".doc-title");
const statusEl = $(".doc-status");
const toolbar = $(".doc-toolbar");
const outlineList = $(".outline-list");
const wordsEl = $(".outline-words");
const peersEl = $(".peers");
const paper = $(".doc-paper");
const historyPanel = $(".doc-history");
const historyBody = $(".history-body");

let handle = null;
let doc = null;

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
const BLOCKS = [
  ["p", "Text"], ["h1", "Chapter heading"], ["h2", "Section heading"], ["h3", "Subsection"], ["h4", "Sub-subsection"],
  ["hf", "Front-matter heading"], ["figure", "Figure caption"], ["table", "Table caption"],
];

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

function buildToolbar() {
  const editor = handle.editor;
  const blockSelect = el("select", { class: "tb-select", "aria-label": "Block type" }, BLOCKS.map(([v, l]) => el("option", { value: v, text: l })));
  blockSelect.addEventListener("change", () => setBlock(editor, blockSelect.value));

  const btn = (name, label, run, isActive) => {
    const b = el("button", { type: "button", class: "tb-btn", "aria-label": label, title: label, html: name.length > 2 ? name : `<b>${name}</b>` });
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", () => run(editor.chain().focus()));
    b._active = isActive;
    return b;
  };
  const sym = (path) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
  const buttons = [
    btn(sym('<path d="M9 14l-4-4 4-4M5 10h10a4 4 0 0 1 0 8h-3"/>'), "Undo", (c) => c.undo().run()),
    btn(sym('<path d="M15 14l4-4-4-4M19 10H9a4 4 0 0 0 0 8h3"/>'), "Redo", (c) => c.redo().run()),
    "sep",
    btn("B", "Bold", (c) => c.toggleBold().run(), () => editor.isActive("bold")),
    btn("<i>I</i>", "Italic", (c) => c.toggleItalic().run(), () => editor.isActive("italic")),
    btn("<u>U</u>", "Underline", (c) => c.toggleUnderline().run(), () => editor.isActive("underline")),
    btn("<s>S</s>", "Strikethrough", (c) => c.toggleStrike().run(), () => editor.isActive("strike")),
    btn(sym('<path d="M4 20h16M7 16l7-12 4 3-7 12H7z"/>'), "Highlight", (c) => c.toggleHighlight().run(), () => editor.isActive("highlight")),
    btn(sym('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'), "Link", () => {
      if (editor.isActive("link")) return editor.chain().focus().unsetLink().run();
      askUrl("Link address", (href) => editor.chain().focus().extendMarkRange("link").setLink({ href: /^https?:|^mailto:/i.test(href) ? href : `https://${href}` }).run());
    }, () => editor.isActive("link")),
    "sep",
    btn(sym('<path d="M4 6h16M4 12h10M4 18h16"/>'), "Align left", (c) => c.setTextAlign("left").run(), () => editor.isActive({ textAlign: "left" })),
    btn(sym('<path d="M4 6h16M7 12h10M4 18h16"/>'), "Centre", (c) => c.setTextAlign("center").run(), () => editor.isActive({ textAlign: "center" })),
    btn(sym('<path d="M4 6h16M10 12h10M4 18h16"/>'), "Align right", (c) => c.setTextAlign("right").run(), () => editor.isActive({ textAlign: "right" })),
    btn(sym('<path d="M4 6h16M4 12h16M4 18h16"/>'), "Justify", (c) => c.setTextAlign("justify").run(), () => editor.isActive({ textAlign: "justify" })),
    "sep",
    btn(sym('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>'), "Bulleted list", (c) => c.toggleBulletList().run(), () => editor.isActive("bulletList")),
    btn(sym('<path d="M10 6h10M10 12h10M10 18h10M4 5h1v3M4 11h2l-2 3h2M4 17h2v4H4"/>'), "Numbered list", (c) => c.toggleOrderedList().run(), () => editor.isActive("orderedList")),
    btn(sym('<path d="M7 7h4v4H8c0 2 1 3 3 3v2c-3 0-5-2-5-5zM14 7h4v4h-3c0 2 1 3 3 3v2c-3 0-5-2-5-5z"/>'), "Quote", (c) => c.toggleBlockquote().run(), () => editor.isActive("blockquote")),
  ];

  const insert = el("select", { class: "tb-select", "aria-label": "Insert" }, [
    el("option", { value: "", text: "Insert…" }),
    el("option", { value: "contents", text: "Table of contents" }),
    el("option", { value: "figures", text: "List of figures" }),
    el("option", { value: "tables", text: "List of tables" }),
    el("option", { value: "table", text: "Table" }),
    el("option", { value: "image", text: "Image from link" }),
    el("option", { value: "pagebreak", text: "Page break" }),
  ]);
  insert.addEventListener("change", () => {
    const v = insert.value;
    insert.value = "";
    const c = editor.chain().focus();
    if (v === "contents" || v === "figures" || v === "tables") c.insertContent({ type: "tocBlock", attrs: { kind: v } }).run();
    else if (v === "table") c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    else if (v === "pagebreak") c.insertContent({ type: "pageBreak" }).run();
    else if (v === "image") insertImage();
  });

  const numbering = el("select", { class: "tb-select", "aria-label": "Heading numbering", title: "Heading numbering" }, [
    el("option", { value: "none", text: "No numbering" }),
    el("option", { value: "numeric", text: "Numbered: 1, 1.1" }),
    el("option", { value: "chapters", text: "Chapters: Chapter 1, 1.1" }),
  ]);
  numbering.addEventListener("change", () => handle.setMeta("numbering", numbering.value));

  toolbar.replaceChildren(blockSelect, ...buttons.map((b) => (b === "sep" ? el("span", { class: "tb-sep" }) : b)), el("span", { class: "tb-sep" }), insert, numbering);

  const refresh = () => {
    blockSelect.value = currentBlock(editor);
    buttons.forEach((b) => b !== "sep" && b._active && b.classList.toggle("on", b._active()));
  };
  editor.on("selectionUpdate", refresh);
  editor.on("transaction", refresh);
  return { numbering };
}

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

// ---------- History panel ----------
const timeFmt = (ms) => new Date(ms).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function preview(version) {
  const overlay = el("div", { class: "modal-backdrop" });
  const body = el("div", { class: "version-preview print-doc" + (doc.template === "ashesi" ? " ashesi" : "") }, [el("p", { class: "muted", text: "Loading version…" })]);
  const close = () => overlay.remove();
  overlay.append(el("div", { class: "modal version-modal", role: "dialog", "aria-modal": "true", "aria-label": "Version preview" }, [
    el("div", { class: "modal-head" }, [
      el("div", {}, [el("h2", { text: version.label }), el("p", { class: "muted", text: `${timeFmt(version.created_at)} · ${version.words.toLocaleString()} words` })]),
      el("div", { class: "card-actions" }, [
        el("button", { class: "btn btn-primary btn-sm", type: "button", text: "Restore this version", onclick: () => restore(version, close) }),
        el("button", { class: "icon-btn", type: "button", "aria-label": "Close", html: icon("x"), onclick: close }),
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

const loadVersion = (id) =>
  fetch(`/api/documents/${encodeURIComponent(docId)}/state?version=${id}`, { credentials: "same-origin" })
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("Couldn't load this version"))))
    .then((buf) => readState(new Uint8Array(buf)));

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
          el("div", { class: "card-actions" }, [el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Preview", onclick: () => preview(v) })]),
        ]),
      ])
    );
    historyBody.replaceChildren(
      el("p", { class: "hist-title", text: "Who edited" }),
      sessions.length ? el("ol", { class: "hist-list" }, sessions) : el("p", { class: "muted small", text: "No edits yet." }),
      el("p", { class: "hist-title", text: "Versions" }),
      versions.length ? el("ol", { class: "hist-list" }, versions) : el("p", { class: "muted small", text: "Versions are saved automatically after a few minutes without edits, or press Save version." })
    );
  } catch (err) {
    historyBody.replaceChildren(el("p", { class: "muted small", text: err.message }));
  }
}

// ---------- Wiring ----------
function toggle(name, show) {
  const panel = name === "outline" ? $(".doc-outline") : historyPanel;
  const button = document.querySelector(`[data-toggle="${name}"]`);
  const open = show === undefined ? panel.hidden : show;
  panel.hidden = !open;
  button.setAttribute("aria-pressed", String(open));
  if (name === "history" && open) loadHistory();
}
document.querySelectorAll("[data-toggle]").forEach((b) => b.addEventListener("click", () => toggle(b.dataset.toggle)));
if (window.innerWidth < 1100) toggle("outline", false);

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
  doc = data.document;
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
    onStatus: setStatus,
    onOutline: (o) => { renderOutline(o); handle && countWords(); },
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
  handle.editor.on("update", ({ transaction }) => {
    countWords();
    if (!transaction.getMeta("y-sync$")) touch();
  });
  countWords();
}

init().catch((err) => paper.replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Couldn't open this document" }), err.message])));
