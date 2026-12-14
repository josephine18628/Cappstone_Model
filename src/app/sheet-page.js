// Spreadsheet page: the title, who's here, import and download, and the version history around the editor
// (editor/sheet.js). Saved versions can be previewed and restored; restoring is one undoable edit.
import { mountSheet } from "/app/editor/sheet.js?v=a8a9894uzhc";

const K = window.Kowari;
const { el } = K;
const $ = (s, root = document) => root.querySelector(s);
const docId = new URLSearchParams(location.search).get("id") || "";

let sheet = null;
let doc = null;
const status = $(".tex-status");
const titleInput = $(".tex-title");
const historyEl = $(".sheet-history");

const STATUS = { connecting: "Connecting…", connected: "Connected", disconnected: "Offline: changes will sync when you're back", synced: "All changes saved", empty: "This spreadsheet couldn't be loaded." };

// ---------- title and "last edited" ----------
let titleTimer = null;
titleInput.addEventListener("input", () => {
  clearTimeout(titleTimer);
  document.title = (titleInput.value || "Untitled spreadsheet") + " | Kowari";
  titleTimer = setTimeout(() => K.api(`/api/documents/${encodeURIComponent(docId)}`, { method: "PATCH", body: { title: titleInput.value } }).catch(() => {}), 800);
});
titleInput.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sheet && sheet.focus(); } });
let touchTimer = null;
function touched() {
  if (touchTimer) return;
  touchTimer = setTimeout(() => { touchTimer = null; K.api(`/api/documents/${encodeURIComponent(docId)}`, { method: "PATCH", body: {} }).catch(() => {}); }, 30000);
}

function renderPeers(list) {
  $(".tex-peers").replaceChildren(...list.slice(0, 5).map((p) => {
    const b = el("button", { type: "button", class: "sheet-peer", title: `${p.name}: go to where they are` }, [K.avatarEl(p.avatar, p.name, "sm")]);
    b.style.boxShadow = "0 0 0 2px " + p.color;
    b.addEventListener("click", () => sheet && sheet.follow(p));
    return b;
  }));
}

// ---------- download ----------
$("[data-download]").addEventListener("click", (e) => {
  if (!sheet) return;
  const b = e.currentTarget;
  document.querySelectorAll(".sheet-menu").forEach((m) => m.remove());
  const r = b.getBoundingClientRect();
  const item = (label, sub, run) => {
    const x = el("button", { type: "button", class: "sheet-menu-item" }, [el("b", { text: label }), el("span", { class: "muted small", text: sub })]);
    x.addEventListener("click", () => { menu.remove(); run(); });
    return x;
  };
  const title = titleInput.value || "Spreadsheet";
  const menu = el("div", { class: "sheet-menu", role: "menu" }, [
    item("Excel workbook (.xlsx)", "Every sheet, with formulas and formatting", async () => {
      K.toast("Preparing the Excel file…");
      try {
        const out = await sheet.exportXlsx(title);
        if (out && out.charts) K.toast(`Downloaded. Charts stay in Kowari: Excel files from here don't include them yet (${out.charts} chart${out.charts === 1 ? "" : "s"}).`);
      } catch (err) { K.toast("The Excel file couldn't be made: " + (err.message || err)); }
    }),
    item("CSV (this sheet)", "Values only, for other tools", () => sheet.exportCsv(title).catch((err) => K.toast(err.message))),
  ]);
  menu.style.left = Math.max(8, Math.min(r.right - 260, innerWidth - 268)) + "px";
  menu.style.top = r.bottom + 6 + "px";
  document.body.append(menu);
  setTimeout(() => document.addEventListener("pointerdown", function close(ev) { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener("pointerdown", close, true); } }, true), 0);
});

// ---------- import ----------
const importInput = $("[data-import] input");
importInput.addEventListener("change", () => {
  const file = importInput.files[0];
  importInput.value = "";
  if (file) importAsk(file);
});
async function importAsk(file, { replace = null } = {}) {
  if (!sheet) return;
  if (file.size > 30 * 1024 * 1024) return K.toast("Files can be up to 30 MB.");
  K.toast(`Reading ${file.name}…`);
  let result;
  try { result = await sheet.importFile(file); } catch (err) { return K.toast(err.message || "That file couldn't be read."); }
  const go = async (mode) => {
    if (mode === "replace") {
      // Keep what's here as a version first
      await K.api(`/api/documents/${encodeURIComponent(docId)}/history`, { method: "POST", body: { label: `Before importing ${file.name}`.slice(0, 80) } }).catch(() => {});
      sheet.replaceAll(result.sheets);
    } else sheet.addSheets(result.sheets);
    const n = result.sheets.length;
    K.toast(`Imported ${n} sheet${n === 1 ? "" : "s"} from ${file.name}.` + (result.warnings.length ? " " + result.warnings.join(" ") : ""));
  };
  if (replace !== null) return go(replace ? "replace" : "add");
  const overlay = el("div", { class: "modal-backdrop" });
  const close = () => overlay.remove();
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  overlay.append(el("div", { class: "modal sheet-import-modal", role: "dialog", "aria-modal": "true", "aria-label": "Import" }, [
    el("h2", { text: `Import ${file.name}` }),
    el("p", { class: "muted", text: `${result.sheets.length} sheet${result.sheets.length === 1 ? "" : "s"}: ${result.sheets.map((s) => s.name).join(", ")}` }),
    ...result.warnings.map((w) => el("p", { class: "small muted", text: w })),
    el("div", { class: "sheet-import-actions" }, [
      el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Cancel", onclick: close }),
      el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Add as new sheets", onclick: () => { close(); go("add"); } }),
      el("button", { class: "btn btn-primary btn-sm", type: "button", text: "Replace this spreadsheet", onclick: () => { close(); go("replace"); } }),
    ]),
  ]));
  document.body.append(overlay);
  overlay.querySelector(".btn-primary").focus();
}
// A dataset's file ("Open in spreadsheet" on a dataset page): fetched through Kowari, imported in full, with a
// Source sheet saying where it came from (for citing it)
async function datasetImport() {
  const k = "kowari-sheet-dataset-" + docId;
  let pending = null;
  try { pending = JSON.parse(sessionStorage.getItem(k) || "null"); sessionStorage.removeItem(k); } catch (e) {}
  if (!pending) return false;
  status.textContent = "Fetching the dataset file…";
  try {
    const res = await fetch(`/api/datasets/file?id=${encodeURIComponent(pending.dataset)}&url=${encodeURIComponent(pending.url)}`, { credentials: "same-origin" });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "The file couldn't be fetched.");
    const name = decodeURIComponent(res.headers.get("X-File-Name") || "data.csv");
    const file = new File([await res.blob()], name);
    status.textContent = "Reading the file…";
    const result = await sheet.importFile(file);
    const today = new Date();
    const source = {
      name: "Source",
      cells: {
        "0:0": "Source of this data", "2:0": "Dataset", "2:1": pending.title || "", "3:0": "File", "3:1": pending.name || name,
        "4:0": "From", "4:1": pending.source || "", "5:0": "Publisher", "5:1": pending.publisher || "", "6:0": "Licence", "6:1": pending.license || "",
        "7:0": "Link", "7:1": pending.page ? `=HYPERLINK("${String(pending.page).replace(/"/g, "%22")}")` : "", "8:0": "Opened", "8:1": `${String(today.getDate()).padStart(2, "0")}/${String(today.getMonth() + 1).padStart(2, "0")}/${today.getFullYear()}`,
      },
      styles: { "0:0": { b: true, fs: 14 }, ...Object.fromEntries([2, 3, 4, 5, 6, 7, 8].map((r) => [`${r}:0`, { b: true }])) },
      cols: { 0: { w: 110 }, 1: { w: 520 } },
    };
    sheet.replaceAll([...result.sheets, source]);
    const rows = result.sheets.reduce((n, s) => n + new Set(Object.keys(s.cells || {}).map((x) => x.split(":")[0])).size, 0);
    K.toast(`Opened ${name}: ${rows.toLocaleString()} rows${result.sheets.length > 1 ? ` on ${result.sheets.length} sheets` : ""}. The Source sheet says where it came from.` + (result.warnings.length ? " " + result.warnings.join(" ") : ""));
  } catch (err) {
    K.toast(err.message || "The file couldn't be opened.");
  }
  status.textContent = STATUS.synced;
  return true;
}

// A file chosen on the Documents page ("Import Excel or CSV") arrives here to be imported once
function pendingImport() {
  const k = "kowari-sheet-import-" + docId;
  let raw = null;
  try { raw = sessionStorage.getItem(k); sessionStorage.removeItem(k); } catch (e) {}
  if (!raw) return;
  try {
    const { name, data } = JSON.parse(raw);
    const bin = atob(data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    importAsk(new File([bytes], name), { replace: true });
  } catch (e) { K.toast("The file couldn't be imported."); }
}
// Dropping a file on the page imports it
document.addEventListener("dragover", (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) e.preventDefault(); });
document.addEventListener("drop", (e) => {
  const file = e.dataTransfer && e.dataTransfer.files[0];
  if (!file) return;
  e.preventDefault();
  if (/\.(xlsx|csv|tsv)$/i.test(file.name)) importAsk(file); else K.toast("Drop an Excel (.xlsx) or CSV file to import it.");
});

// ---------- history ----------
const timeFmt = (ms) => new Date(ms).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const historyBtn = $("[data-history]");
historyBtn.addEventListener("click", () => {
  const open = historyEl.hidden;
  historyEl.hidden = !open;
  historyBtn.setAttribute("aria-pressed", String(open));
  if (open) loadHistory();
  window.dispatchEvent(new Event("resize"));
});
async function loadHistory() {
  historyEl.replaceChildren(el("p", { class: "muted small", text: "Loading history…" }));
  try {
    const data = await K.api(`/api/documents/${encodeURIComponent(docId)}/history`);
    const save = el("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Save version" });
    save.addEventListener("click", async () => {
      save.disabled = true;
      try { await K.api(`/api/documents/${encodeURIComponent(docId)}/history`, { method: "POST", body: { label: "Saved manually" } }); K.toast("Version saved."); loadHistory(); }
      catch (err) { K.toast(err.message); save.disabled = false; }
    });
    const versions = data.versions.map((v) => {
      const b = el("button", { type: "button", class: "hist-item version" }, [
        el("b", { text: v.label }),
        el("span", { class: "muted small", text: `${timeFmt(v.created_at)} · ${v.words.toLocaleString()} cell${v.words === 1 ? "" : "s"}${v.authors && v.authors.length ? " · " + v.authors.join(", ") : ""}` }),
      ]);
      b.addEventListener("click", () => preview(v));
      return el("li", {}, [b]);
    });
    const sessions = data.sessions.slice(0, 30).map((s) => el("li", { class: "hist-item" }, [
      el("b", { text: s.note || s.user_name }),
      el("span", { class: "muted small", text: `${s.note ? s.user_name + " · " : ""}${timeFmt(s.started_at)}${s.edits ? ` · ${s.edits} edit${s.edits === 1 ? "" : "s"}` : ""}` }),
    ]));
    historyEl.replaceChildren(
      el("div", { class: "sheet-history-head" }, [el("b", { text: "Versions" }), save]),
      versions.length ? el("ol", { class: "hist-list" }, versions) : el("p", { class: "muted small", text: "Versions are saved automatically after a few minutes without edits, or press Save version." }),
      el("b", { class: "sheet-history-sub", text: "Edits" }),
      sessions.length ? el("ol", { class: "hist-list" }, sessions) : el("p", { class: "muted small", text: "No edits yet." }),
    );
  } catch (err) {
    historyEl.replaceChildren(el("p", { class: "muted small", text: err.message || "History couldn't be loaded." }));
  }
}
async function loadVersion(id) {
  const res = await fetch(`/api/documents/${encodeURIComponent(docId)}/state?version=${id}`, { credentials: "same-origin" });
  if (!res.ok) throw new Error("That version couldn't be loaded.");
  return sheet.readVersion(new Uint8Array(await res.arrayBuffer()));
}
// A read-only look at an old version: its sheets' cells as a table (first 200 rows × 30 columns)
async function preview(version) {
  const overlay = el("div", { class: "modal-backdrop" });
  const close = () => overlay.remove();
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  const body = el("div", { class: "sheet-version-body" }, [el("p", { class: "muted", text: "Loading version…" })]);
  const restoreBtn = el("button", { class: "btn btn-primary btn-sm", type: "button", text: "Restore this version" });
  overlay.append(el("div", { class: "modal version-modal sheet-version-modal", role: "dialog", "aria-modal": "true", "aria-label": "Version preview" }, [
    el("div", { class: "version-head" }, [
      el("div", {}, [el("h2", { text: version.label }), el("p", { class: "muted", text: timeFmt(version.created_at) })]),
      el("div", { class: "sheet-import-actions" }, [restoreBtn, el("button", { class: "icon-btn", type: "button", "aria-label": "Close", html: K.icon("x"), onclick: close })]),
    ]),
    body,
  ]));
  document.body.append(overlay);
  let sheets;
  try { sheets = await loadVersion(version.id); } catch (err) { body.replaceChildren(el("p", { class: "muted", text: err.message })); return; }
  const tabs = el("div", { class: "sheet-version-tabs" });
  const table = el("div", { class: "sheet-version-table" });
  const { evaluateWorkbook, display, readInput } = await import("/app/editor/sheet.js?v=a8a9894uzhc").then((m) => m.versionTools());
  const calc = evaluateWorkbook({ sheets });
  const show = (s) => {
    tabs.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.id === s.id));
    let rows = 0, cols = 0;
    for (const k of Object.keys(s.cells || {})) { const [r, c] = k.split(":").map(Number); rows = Math.max(rows, r + 1); cols = Math.max(cols, c + 1); }
    rows = Math.min(rows, 200); cols = Math.min(cols, 30);
    const colName = (c) => { let s2 = ""; c++; while (c) { const m = (c - 1) % 26; s2 = String.fromCharCode(65 + m) + s2; c = Math.floor((c - 1) / 26); } return s2; };
    const head = el("tr", {}, [el("th", { text: "" }), ...Array.from({ length: cols }, (_, c) => el("th", { text: colName(c) }))]);
    const trs = Array.from({ length: rows }, (_, r) => el("tr", {}, [el("th", { text: String(r + 1) }), ...Array.from({ length: cols }, (_, c) => {
      const st = (s.styles || {})[`${r}:${c}`] || {};
      const v = calc.value(s.id, r, c);
      // "14/12/2026" or "12%" typed into a cell shows as typed, like in the editor
      const input = (s.cells || {})[`${r}:${c}`];
      const fmt = st.nf || (input && input[0] !== "=" ? readInput(input).format : null);
      const td = el("td", { text: display(v, fmt).text });
      if (st.b) td.style.fontWeight = "700";
      if (st.bg) td.style.background = st.bg;
      if (st.fc) td.style.color = st.fc;
      if (typeof v === "number") td.style.textAlign = "right";
      return td;
    })]));
    table.replaceChildren(rows ? el("table", {}, [el("thead", {}, [head]), el("tbody", {}, trs)]) : el("p", { class: "muted", text: "This sheet was empty." }));
  };
  tabs.replaceChildren(...sheets.map((s) => { const b = el("button", { type: "button", text: s.name }); b.dataset.id = s.id; b.addEventListener("click", () => show(s)); return b; }));
  body.replaceChildren(tabs, table);
  if (sheets[0]) show(sheets[0]);
  restoreBtn.addEventListener("click", async () => {
    restoreBtn.disabled = true;
    try {
      // The server keeps the current state as a version; then the old sheets are put back as an ordinary edit
      await K.api(`/api/documents/${encodeURIComponent(docId)}/restore`, { method: "POST", body: { version: version.id } });
      sheet.replaceAll(sheets);
      close();
      K.toast("Version restored. What was here before is saved as a version, and Undo brings it back.");
      loadHistory();
    } catch (err) {
      K.toast(err.message);
      restoreBtn.disabled = false;
    }
  });
}

// ---------- start ----------
async function init() {
  if (!docId) { location.replace("/documents"); return; }
  let user, data;
  try { [user, data] = await Promise.all([K.user, K.api(`/api/documents/${encodeURIComponent(docId)}`)]); }
  catch (err) { $(".sheet-loading").textContent = err.message || "This spreadsheet couldn't be opened."; return; }
  doc = data.document;
  const t = String(doc.template);
  if (t.startsWith("latex-")) { location.replace(`/tex?id=${encodeURIComponent(docId)}`); return; }
  if (t !== "sheet" && !t.startsWith("sheet-")) { location.replace(`/doc?id=${encodeURIComponent(docId)}`); return; }
  titleInput.value = doc.title;
  document.title = doc.title + " | Kowari";
  sheet = mountSheet({
    element: $(".sheet-editor"), docId, user, template: doc.template,
    onStatus: (s) => { status.textContent = STATUS[s] || s; },
    onPeers: renderPeers,
    onTitle: touched,
    onReady: async () => { if (!(await datasetImport())) pendingImport(); },
  });
  // The open spreadsheet, for the browser console (checks and support)
  window.KowariSheet = sheet;
}
init();
