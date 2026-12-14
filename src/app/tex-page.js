// LaTeX editor page, Overleaf-style: project files on the left, the collaborative editor in the middle,
// the compiled PDF on the right (pdf.js). Compiles a moment after typing stops, or on Ctrl/⌘ + S.
// Errors from the log are listed under the PDF and marked in the editor; clicking one jumps to its line.
import { mountTex } from "/app/editor/tex.js?v=7c0f53c0r8j";

const K = window.Kowari;
const { el } = K;
const $ = (s, root = document) => root.querySelector(s);
const docId = new URLSearchParams(location.search).get("id") || "";
const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/";

let tex = null;
let doc = null;
let pdfUrl = null;
let lastPdf = null;
let zoom = Number(localStorage.getItem("kowari-tex-zoom")) || 1;
let compiling = false;
let queued = false;
let autoTimer = null;
let lastSnapshot = "";

const status = $(".tex-status");
const compileStatus = $(".tex-compile-status");
const pagesEl = $(".tex-pages");
const logEl = $(".tex-log");
const filesEl = $(".tex-files");
const compileBtn = $("[data-compile]");
const autoBox = $("[data-auto]");
const download = $("[data-download]");

try { autoBox.checked = localStorage.getItem("kowari-tex-auto") !== "0"; } catch (e) {}
autoBox.addEventListener("change", () => { try { localStorage.setItem("kowari-tex-auto", autoBox.checked ? "1" : "0"); } catch (e) {} });

// ---------- files ----------
let fileList = [];
let currentPath = null;
let outline = [];
function drawFiles() {
  const main = tex ? tex.meta().main || "main.tex" : "main.tex";
  const add = el("button", { type: "button", class: "icon-btn", title: "New file", "aria-label": "New file", html: K.icon("plus") });
  add.addEventListener("click", newFile);
  const upload = el("label", { class: "icon-btn", title: "Upload an image", "aria-label": "Upload an image" }, [el("span", { html: K.icon("upload") })]);
  const input = el("input", { type: "file", accept: "image/png,image/jpeg,application/pdf", hidden: true });
  input.addEventListener("change", () => { if (input.files[0]) uploadImage(input.files[0]); input.value = ""; });
  upload.append(input);
  const linkImg = el("button", { type: "button", class: "icon-btn", title: "Add an image from a link", "aria-label": "Add an image from a link", html: K.icon("link") });
  linkImg.addEventListener("click", imageFromLink);
  const rows = fileList.map((f) => {
    const depth = f.path.split("/").length - 1;
    const b = el("button", { type: "button", class: "tex-file" + (f.path === currentPath ? " on" : "") + (f.kind === "image" ? " image" : ""), style: "padding-left:" + (10 + depth * 14) + "px", title: f.path }, [
      el("span", { class: "tex-file-icon", text: f.kind === "image" ? "🖼" : /\.bib$/.test(f.path) ? "📚" : "📄" }),
      el("span", { class: "tex-file-name", text: f.path.split("/").pop() }),
      f.path === main ? el("span", { class: "tex-main-badge", text: "main" }) : null,
    ]);
    b.addEventListener("click", () => { if (f.kind === "text") { tex.open(f.path); currentPath = f.path; drawFiles(); showPane("code"); } else K.toast(f.path + " is an image: use \\includegraphics{" + f.path + "}"); });
    b.addEventListener("contextmenu", (e) => { e.preventDefault(); fileMenu(f, b); });
    const more = el("button", { type: "button", class: "tex-file-more", "aria-label": "Options for " + f.path, html: K.icon("more") });
    more.addEventListener("click", (e) => { e.stopPropagation(); fileMenu(f, more); });
    return el("div", { class: "tex-file-row" }, [b, more]);
  });
  const folders = [...new Set(fileList.map((f) => f.path.split("/").slice(0, -1).join("/")).filter(Boolean))];
  filesEl.replaceChildren(
    el("div", { class: "tex-files-head" }, [el("b", { text: "Files" }), el("span", { class: "spacer" }), add, upload, linkImg]),
    el("div", { class: "tex-file-list" }, rows.length ? rows : [el("p", { class: "muted small", text: "Loading…" })]),
    folders.length ? el("p", { class: "muted small tex-folders", text: "Folders: " + folders.join(", ") }) : null,
    el("div", { class: "tex-files-head" }, [el("b", { text: "Outline" })]),
    el("ol", { class: "tex-outline" }, outline.length ? outline.map((h) => {
      const b = el("button", { type: "button", style: "padding-left:" + (4 + Math.max(0, h.level - 1) * 12) + "px", text: h.text || "(untitled)" });
      b.addEventListener("click", () => { tex.goTo(h.path, h.line); currentPath = h.path; drawFiles(); showPane("code"); });
      return el("li", { class: "l" + h.level }, [b]);
    }) : [el("li", { class: "muted small", text: "Add \\section{…} and it shows here." })]),
  );
}

let menu = null;
function fileMenu(f, anchor) {
  if (menu) menu.remove();
  const main = tex.meta().main || "main.tex";
  const item = (label, fn, cls) => { const b = el("button", { type: "button", class: "fb-menu-item" + (cls ? " " + cls : ""), text: label }); b.addEventListener("click", () => { menu.remove(); menu = null; fn(); }); return b; };
  menu = el("div", { class: "fb-menu tex-menu", role: "menu" }, [el("div", { class: "fb-menu-list" }, [
    item("Rename", () => {
      const to = prompt("New name", f.path);
      if (!to || to === f.path) return;
      if (!/^[\w.-]+(\/[\w.-]+)*$/.test(to)) return K.toast("Use letters, numbers, dots, dashes and / for folders.");
      if (!tex.renameFile(f.path, to)) K.toast("A file with that name already exists.");
    }),
    f.kind === "text" && /\.tex$/.test(f.path) && f.path !== main ? item("Set as main file", () => { tex.setMain(f.path); K.toast(f.path + " is now compiled"); }) : null,
    f.path !== main ? item("Delete", () => { if (confirmDelete(f.path)) tex.deleteFile(f.path); }, "danger-text") : null,
  ].filter(Boolean))]);
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.top = r.bottom + 4 + "px";
  menu.style.left = Math.min(r.left, innerWidth - 300) + "px";
  setTimeout(() => document.addEventListener("pointerdown", function off(e) { if (menu && !menu.contains(e.target)) { menu.remove(); menu = null; document.removeEventListener("pointerdown", off); } }), 0);
}
function confirmDelete(path) { return window.confirm("Delete " + path + "? Everyone on the project loses it (it stays in the version history)."); }

function newFile() {
  const name = prompt("New file name (e.g. chapters/methodology.tex or appendix.tex)", "chapters/new-chapter.tex");
  if (!name) return;
  if (!/^[\w.-]+(\/[\w.-]+)*\.(tex|bib|sty|cls|txt)$/.test(name)) return K.toast("Use a name ending in .tex or .bib (letters, numbers, dashes; / for folders).");
  const starter = /\.tex$/.test(name) ? "\\chapter{" + name.split("/").pop().replace(/\.tex$/, "").replace(/[-_]/g, " ") + "}\n\n" : "";
  if (!tex.createFile(name, starter)) return K.toast("That file already exists.");
  tex.open(name);
  currentPath = name;
  drawFiles();
  K.toast("Added " + name + ". Include it with \\input{" + name.replace(/\.tex$/, "") + "}");
}

function uploadImage(file) {
  if (file.size > 1.5 * 1024 * 1024) return K.toast("Images can be up to 1.5 MB. Use “Add an image from a link” for bigger ones.");
  const reader = new FileReader();
  reader.onload = () => {
    const data = String(reader.result).split(",")[1];
    const name = "images/" + file.name.replace(/[^\w.-]+/g, "-").toLowerCase();
    tex.addImage(name, { data, type: file.type });
    K.toast("Added " + name + ". Use \\includegraphics{" + name + "}");
    if (currentPath) tex.insert("\\includegraphics[width=0.8\\linewidth]{" + name + "}");
  };
  reader.readAsDataURL(file);
}
function imageFromLink() {
  const url = prompt("Image link (https, PNG, JPEG or PDF)");
  if (!url) return;
  if (!/^https:\/\/\S+\.(png|jpe?g|pdf)(\?\S*)?$/i.test(url)) return K.toast("Use an https link ending in .png, .jpg or .pdf.");
  const name = "images/" + url.split("?")[0].split("/").pop().replace(/[^\w.-]+/g, "-").toLowerCase();
  tex.addImage(name, { url });
  K.toast("Added " + name);
}

// ---------- compiling ----------
async function compile(manual) {
  if (!tex) return;
  const snap = tex.snapshot();
  const key = JSON.stringify(snap);
  if (!manual && key === lastSnapshot) return;
  if (compiling) { queued = true; return; }
  compiling = true;
  lastSnapshot = key;
  compileBtn.classList.add("busy");
  compileBtn.querySelector("span").textContent = "Compiling…";
  compileStatus.textContent = "Compiling…";
  const t0 = performance.now();
  try {
    const res = await fetch(`/api/documents/${encodeURIComponent(docId)}/compile`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: key });
    const type = res.headers.get("Content-Type") || "";
    if (res.ok && type.includes("pdf")) {
      const bytes = new Uint8Array(await res.arrayBuffer());
      lastPdf = bytes;
      await render(bytes);
      tex.setErrors([]);
      showLog(null);
      const secs = ((performance.now() - t0) / 1000).toFixed(1);
      compileStatus.textContent = res.headers.get("X-Kowari-Cache") === "hit" ? "Up to date" : "Compiled in " + secs + " s";
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
      pdfUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      download.href = pdfUrl;
      download.download = (($(".tex-title").value || "document").replace(/[\\/:*?"<>|]+/g, " ").trim() || "document") + ".pdf";
      download.removeAttribute("aria-disabled");
    } else {
      const body = await res.json().catch(() => ({}));
      if (res.status === 422) {
        tex.setErrors(body.errors || []);
        showLog(body);
        compileStatus.textContent = (body.errors || []).length ? (body.errors.length + " error" + (body.errors.length === 1 ? "" : "s")) : "LaTeX couldn't build the PDF";
      } else {
        compileStatus.textContent = body.error || "Couldn't compile";
        if (manual) K.toast(body.error || "Couldn't compile.");
      }
    }
  } catch (err) {
    compileStatus.textContent = "Couldn't reach the compiler";
  }
  compiling = false;
  compileBtn.classList.remove("busy");
  compileBtn.querySelector("span").textContent = "Recompile";
  if (queued) { queued = false; compile(false); }
}

function showLog(result) {
  if (!result) { logEl.hidden = true; logEl.replaceChildren(); return; }
  const errs = result.errors || [];
  logEl.hidden = false;
  logEl.replaceChildren(
    el("div", { class: "tex-log-head" }, [el("b", { text: errs.length ? errs.length + " error" + (errs.length === 1 ? "" : "s") : "Build failed" }), el("span", { class: "spacer" }), el("button", { type: "button", class: "icon-btn", "aria-label": "Hide log", html: K.icon("x"), onclick: () => { logEl.hidden = true; } })]),
    el("ol", { class: "tex-errors" }, errs.map((e) => {
      const b = el("button", { type: "button" }, [el("span", { class: "tex-err-at", text: e.file + (e.line ? ":" + e.line : "") }), el("span", { text: e.message })]);
      b.addEventListener("click", () => { tex.goTo(e.file, e.line); currentPath = e.file; drawFiles(); showPane("code"); });
      return el("li", {}, [b]);
    })),
    result.log ? el("details", { class: "tex-raw" }, [el("summary", { text: "Full log" }), el("pre", { text: result.log })]) : null,
  );
}

// ---------- PDF preview (pdf.js) ----------
let pdfjs = null;
async function render(bytes) {
  if (!pdfjs) {
    pdfjs = await import(PDFJS + "pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.mjs";
  }
  const scrollTop = pagesEl.scrollTop;
  const ratio = pagesEl.scrollHeight ? scrollTop / pagesEl.scrollHeight : 0;
  const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const width = Math.max(240, pagesEl.clientWidth - 32);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const frag = document.createDocumentFragment();
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const scale = (width / base.width) * zoom;
    const vp = page.getViewport({ scale: scale * dpr });
    const canvas = document.createElement("canvas");
    canvas.width = vp.width;
    canvas.height = vp.height;
    canvas.style.width = vp.width / dpr + "px";
    canvas.style.height = vp.height / dpr + "px";
    canvas.className = "tex-page-canvas";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "Page " + n + " of " + pdf.numPages);
    await page.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise;
    frag.append(canvas);
  }
  pagesEl.replaceChildren(frag);
  pagesEl.scrollTop = ratio * pagesEl.scrollHeight;
  $(".tex-zoom").textContent = Math.round(zoom * 100) + "%";
}
document.querySelectorAll("[data-zoom]").forEach((b) => b.addEventListener("click", () => {
  zoom = Math.min(2.5, Math.max(0.5, Math.round((zoom + Number(b.dataset.zoom) * 0.1) * 10) / 10));
  try { localStorage.setItem("kowari-tex-zoom", String(zoom)); } catch (e) {}
  if (lastPdf) render(lastPdf);
  else $(".tex-zoom").textContent = Math.round(zoom * 100) + "%";
}));
let resizeTimer = null;
new ResizeObserver(() => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (lastPdf) render(lastPdf); }, 250); }).observe(pagesEl);

// ---------- panes (phones) ----------
function showPane(pane) {
  $(".tex-body").dataset.show = pane;
  document.querySelectorAll("[data-pane]").forEach((b) => { const on = b.dataset.pane === pane; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); });
}
document.querySelectorAll("[data-pane]").forEach((b) => b.addEventListener("click", () => showPane(b.dataset.pane)));

// ---------- title, peers, status ----------
const titleInput = $(".tex-title");
let titleTimer = null;
titleInput.addEventListener("input", () => {
  clearTimeout(titleTimer);
  document.title = (titleInput.value || "Untitled") + " | Kowari";
  titleTimer = setTimeout(() => K.api(`/api/documents/${encodeURIComponent(docId)}`, { method: "PATCH", body: { title: titleInput.value } }).catch(() => {}), 800);
});
function renderPeers(list) {
  $(".tex-peers").replaceChildren(...list.slice(0, 5).map((p) => {
    const a = K.avatarEl(p.avatar, p.name, "sm");
    a.style.boxShadow = "0 0 0 2px " + p.color;
    a.title = p.name + " is here";
    return a;
  }));
}
const STATUS = { connecting: "Connecting…", connected: "Connected", disconnected: "Offline: changes will sync when you're back", synced: "All changes saved" };
let touchTimer = null;

compileBtn.addEventListener("click", () => compile(true));

async function init() {
  if (!docId) { location.replace("/documents"); return; }
  const [user, data] = await Promise.all([K.user, K.api(`/api/documents/${encodeURIComponent(docId)}`)]);
  doc = data.document;
  if (!String(doc.template).startsWith("latex-")) { location.replace(`/doc?id=${encodeURIComponent(docId)}`); return; }
  titleInput.value = doc.title;
  document.title = doc.title + " | Kowari";
  tex = mountTex({
    element: $(".tex-editor"), docId, user, template: doc.template, ownerName: doc.ownerName, title: doc.title,
    onStatus: (s) => { status.textContent = STATUS[s] || s; },
    onFiles: (list, current) => { fileList = list; currentPath = tex ? tex.current() : current; drawFiles(); $(".tex-path").textContent = currentPath || ""; },
    onPeers: renderPeers,
    onMeta: () => drawFiles(),
    onCompileRequest: () => compile(true),
  });
  tex.onOutline((o) => {
    outline = o;
    currentPath = tex.current();
    $(".tex-path").textContent = currentPath || "";
    drawFiles();
    $(".tex-words").textContent = tex.wordCount().toLocaleString() + " words";
    // Keep "last edited" fresh, and recompile after a pause
    if (!touchTimer) touchTimer = setTimeout(() => { touchTimer = null; K.api(`/api/documents/${encodeURIComponent(docId)}`, { method: "PATCH", body: {} }).catch(() => {}); }, 30000);
    clearTimeout(autoTimer);
    if (autoBox.checked) autoTimer = setTimeout(() => compile(false), lastPdf ? 2500 : 600);
  });
}
init().catch((err) => { $(".tex-editor").replaceChildren(el("div", { class: "empty" }, [el("b", { text: "Couldn't open this project" }), err.message])); });
