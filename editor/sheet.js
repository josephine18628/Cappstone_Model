// Kowari spreadsheet editor: a canvas grid (sheet-grid.js) over a shared Yjs workbook (lib/sheets/model.js),
// calculated by lib/sheets/engine.js. Everyone in the document edits live; each person's selection shows.
// Built into src/app/editor/sheet.js with `npm run build` in this folder.
import * as Y from "yjs";
import YProvider from "y-partyserver/provider";
import * as L from "lucide";
import { Grid, REF_COLORS } from "./sheet-grid.js";
import { openWorkbook, DEFAULT_COL_WIDTH, DEFAULT_ROW_HEIGHT } from "../lib/sheets/model.js";
import { Calc, functionNames, evaluateWorkbook } from "../lib/sheets/engine.js";
import { readInput, display, isError, NUMBER_FORMATS, changeDecimals, compareValues, todaySerial, fromSerial } from "../lib/sheets/values.js";
import { a1, colName, parseRange, formatRange, parseA1, key, unkey, quoteSheet, MAX_ROWS, MAX_COLS } from "../lib/sheets/address.js";
import { moveFormula, refsIn, mapRefs, canonicalSheets } from "../lib/sheets/refs.js";
import { continueSeries } from "../lib/sheets/fill.js";
import { prepareRules, ruleStyle, RULE_TYPES } from "../lib/sheets/rules.js";
import { toTSV, parseDelimited, toHTML, payloadFrom, rowsFromHTML } from "../lib/sheets/clipboard.js";
import { FUNCTION_HELP, activeCall, typingName } from "../lib/sheets/functions-help.js";
import { templateSheets } from "../lib/sheets/templates.js";
import { mountCharts } from "./sheet-charts.js";

export { Y };
// For previewing saved versions on the page, without a live editor
export const versionTools = () => ({ evaluateWorkbook, display, readInput });

const COLORS = ["#4928fd", "#e5484d", "#18b170", "#d99a06", "#2a6fb8", "#ba81ee", "#f4889a", "#0f7d4f"];
const colorFor = (id) => COLORS[[...String(id)].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length];
const LOCAL = { local: true }; // the origin of this person's own edits (what undo tracks)
const PALETTE = [
  "#000000", "#434343", "#666666", "#999999", "#b7b7b7", "#d9d9d9", "#efefef", "#ffffff",
  "#d93025", "#e37400", "#f9ab00", "#188038", "#12b5cb", "#2a78d6", "#4928fd", "#c5167f",
  "#fde7e7", "#fff1d6", "#fff8c5", "#e3f6e3", "#dff6fa", "#e3eefc", "#eef0ff", "#fbe4f1",
  "#f4b6b3", "#ffd89e", "#ffe97a", "#a8dfae", "#a6e5ef", "#a9c8f5", "#c2b8ff", "#f3a8d1",
];
const FONTS = ["Geist", "Arial", "Calibri", "Georgia", "Times New Roman", "Courier New", "Verdana", "Trebuchet MS"];
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48];

const ICONS = {
  undo: L.Undo2, redo: L.Redo2, bold: L.Bold, italic: L.Italic, underline: L.Underline, strike: L.Strikethrough,
  color: L.Baseline, fill: L.PaintBucket, borders: L.Grid2x2, merge: L.TableCellsMerge, left: L.AlignLeft, center: L.AlignCenter, right: L.AlignRight,
  top: L.ArrowUpToLine, middle: L.FoldVertical, bottom: L.ArrowDownToLine, wrap: L.WrapText, percent: L.Percent, currency: L.Banknote,
  decMore: L.DecimalsArrowRight, decLess: L.DecimalsArrowLeft, sortAsc: L.ArrowDownAZ, sortDesc: L.ArrowDownZA, filter: L.Funnel,
  chart: L.ChartColumn, rules: L.Highlighter, validate: L.ListChecks, note: L.StickyNote, freeze: L.Snowflake, search: L.Search, sum: L.Sigma,
  plus: L.Plus, chevron: L.ChevronDown, x: L.X, more: L.Ellipsis, clear: L.Eraser, function: L.SquareFunction, zoomIn: L.ZoomIn, zoomOut: L.ZoomOut,
  keyboard: L.Keyboard, list: L.List, trash: L.Trash2, copy: L.Copy, paste: L.ClipboardPaste, cut: L.Scissors, eye: L.Eye, eyeOff: L.EyeOff,
  rowAbove: L.BetweenHorizontalStart, colLeft: L.BetweenVerticalStart, link: L.Link, check: L.Check, painter: L.Paintbrush, indent: L.IndentIncrease, outdent: L.IndentDecrease,
};
export function icon(name, size = 16) {
  const svg = L.createElement(ICONS[name] || L.Square);
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("lucide");
  return svg;
}
function h(tag, attrs = {}, children = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v);
    else if (k === "style" && typeof v === "object") Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of [].concat(children)) if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}
const throttle = (fn, ms) => { let t = 0, timer = null, last; return (...a) => { last = a; const now = Date.now(); if (now - t >= ms) { t = now; fn(...a); } else if (!timer) timer = setTimeout(() => { timer = null; t = Date.now(); fn(...last); }, ms - (now - t)); }; };
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const mod = (e) => (isMac ? e.metaKey : e.ctrlKey);
const fmtNumber = (n) => (Math.abs(n) >= 1e15 || (n !== 0 && Math.abs(n) < 1e-6) ? n.toExponential(4) : Number(n.toPrecision(12)).toLocaleString(undefined, { maximumFractionDigits: 10 }));

// A formula as Excel would tidy it: function names and references in capitals, missing ")" closed
function tidyFormula(text) {
  let s = String(text);
  let depth = 0, inStr = false;
  for (const ch of s) { if (ch === '"') inStr = !inStr; else if (!inStr && ch === "(") depth++; else if (!inStr && ch === ")") depth--; }
  if (inStr) s += '"';
  if (depth > 0) s += ")".repeat(depth);
  // Capitals outside strings
  return s.replace(/("(?:[^"]|"")*")|([A-Za-z_][A-Za-z0-9_.]*)(?=\()/g, (m, str, name) => (str ? str : name.toUpperCase()))
    .split(/("(?:[^"]|"")*")/).map((part, i) => (i % 2 ? part : mapRefs(part, (ref) => (ref.sheet ? undefined : ref.text.toUpperCase())))).join("");
}

// A pointable spot in a formula: right after =, (, an operator or a comma (where clicking a cell inserts its address)
const POINTABLE = /(^=|[=(,+\-*/^&<>:;%]\s*)$/;

export function mountSheet({ element, docId, user, template, readOnly = false, onStatus, onPeers, onTitle, onReady, onAnnounce }) {
  const ydoc = new Y.Doc();
  const provider = new YProvider(location.host, docId, ydoc, { prefix: `/api/documents/${encodeURIComponent(docId)}/live` });
  const color = colorFor(user.id);
  provider.awareness.setLocalStateField("user", { name: user.name, color, id: user.id, avatar: user.avatar });
  provider.on("status", (e) => onStatus && onStatus(e.status));
  // Leaving (closing the tab, reloading) removes this person's cursor for everyone at once, not after a timeout
  const leave = () => { try { provider.awareness.setLocalState(null); } catch (e) {} };
  window.addEventListener("pagehide", leave);
  const wb = openWorkbook(ydoc, Y);
  const undo = new Y.UndoManager(ydoc.getMap("workbook"), { trackedOrigins: new Set([LOCAL]), captureTimeout: 500 });

  let activeId = null;
  const selections = new Map(); // sheet id → last selection there
  let destroyed = false;

  // ---------- calculation ----------
  const extents = new Map();
  const extentOf = (id) => { let e = extents.get(id); if (!e) extents.set(id, (e = wb.extent(id))); return e; };
  const calc = new Calc({ sheets: () => wb.sheets(), input: (id, r, c) => wb.input(id, r, c), extent: extentOf });
  function primeAll() {
    const cells = [];
    for (const s of wb.sheets()) for (const { r, c, input } of wb.entries(s.id)) if (typeof input === "string" && input[0] === "=") cells.push([s.id, r, c]);
    calc.primeAll(cells);
  }

  // ---------- the view the grid draws ----------
  const shownCache = new Map();
  let rulesPrep = null; // conditional formatting for the active sheet, prepared per change
  let validations = [];
  let filterHidden = new Set();
  let preview = null; // { axis, index, size } while dragging a header border
  let reach = { rows: 0, cols: 0 }; // how far the selection has gone, so the grid grows to follow

  function dims() {
    const e = extentOf(activeId);
    const fr = wb.freeze(activeId);
    return {
      rows: Math.min(MAX_ROWS, Math.max(1000, e.rows + 200, reach.rows + 100, (fr.rows || 0) + 50)),
      cols: Math.min(MAX_COLS, Math.max(26, e.cols + 6, reach.cols + 6, (fr.cols || 0) + 10)),
    };
  }
  let dimCache = null;

  // The number format a formula's result gets when its cell has none (dates from date functions, or the
  // format of the first cell it refers to, as Excel does)
  function inferredFormat(id, input) {
    const read = readInput(input);
    if (read.format) return read.format;
    if (read.kind !== "formula") return null;
    const f = read.formula.toUpperCase();
    if (/^\s*(NOW)\(/.test(f)) return "dd/mm/yyyy hh:mm";
    if (/^\s*(TODAY|DATE|EDATE|EOMONTH|WORKDAY|DATEVALUE)\(/.test(f)) return "dd/mm/yyyy";
    if (/^\s*(COUNT|COUNTA|COUNTIF|COUNTIFS|ROWS|COLUMNS|LEN|DAYS|DATEDIF|NETWORKDAYS|YEAR|MONTH|DAY|WEEKDAY|ROW|COLUMN|MATCH|XMATCH|RANK)/.test(f)) return null;
    const first = refsIn(read.formula)[0];
    if (!first) return null;
    const sheet = first.sheet ? wb.sheetByName(first.sheet) : { id };
    const p = first.parts[0];
    if (!sheet || p.row === null || p.col === null) return null;
    const st = wb.style(sheet.id, p.row, p.col);
    if (st && st.nf) return st.nf;
    const src = wb.input(sheet.id, p.row, p.col);
    return src && src[0] !== "=" ? readInput(src).format || null : null;
  }

  function cellView(id, r, c) {
    const k = `${id}|${r}|${c}`;
    if (shownCache.has(k)) return shownCache.get(k);
    const input = wb.input(id, r, c);
    const style = wb.style(id, r, c);
    const note = wb.note(id, r, c);
    const value = calc.value(id, r, c);
    const rule = id === activeId && rulesPrep && rulesPrep.length ? ruleStyle(rulesPrep, r, c, value, ruleFormula) : null;
    const v = validations.find((x) => x.rg && r >= x.rg.r1 && r <= x.rg.r2 && c >= x.rg.c1 && c <= x.rg.c2);
    let out = null;
    if (input !== undefined || value !== null || style || note || rule || v) {
      const nf = (style && style.nf) || (input !== undefined ? inferredFormat(id, input) : null);
      const shown = display(value, nf);
      const merged = rule && (rule.b || rule.fc) ? { ...(style || {}), ...(rule.b ? { b: true } : {}), ...(rule.fc ? { fc: rule.fc } : {}) } : style;
      const numeric = typeof value === "number";
      const items = v ? listItems(v) : null;
      out = {
        text: shown.text, color: shown.color || (rule && rule.fc) || null, bg: (rule && rule.bg) || (style && style.bg) || null, style: merged || null, note: note || null,
        align: isError(value) || typeof value === "boolean" ? "center" : numeric ? "right" : "left", numeric, error: isError(value), value, general: !nf || nf === "General",
        bar: rule && rule.bar, list: items, invalid: Boolean(items && value !== null && value !== "" && !items.some((x) => String(x).toLowerCase() === String(shown.text).toLowerCase())),
      };
    }
    shownCache.set(k, out);
    return out;
  }
  function listItems(v) {
    if (Array.isArray(v.list)) return v.list;
    const rg = parseRange(v.source || "");
    if (!rg) return [];
    const sheet = rg.sheet ? wb.sheetByName(rg.sheet) : { id: activeId };
    if (!sheet) return [];
    const out = [];
    for (let r = rg.r1; r <= Math.min(rg.r2, rg.r1 + 500); r++) for (let c = rg.c1; c <= rg.c2; c++) {
      const x = calc.value(sheet.id, r, c);
      if (x !== null && x !== "" && !isError(x) && !out.includes(display(x).text)) out.push(display(x).text);
    }
    return out;
  }
  // Custom-formula rules: the formula is written for the range's top-left cell and moved to each cell
  const ruleCalcs = new Map();
  function ruleFormula(rule, dr, dc) {
    const text = String(rule.value || "").replace(/^=/, "");
    if (!text) return false;
    const moved = moveFormula(text, dr, dc);
    const rg = parseRange(rule.range);
    const k = `${rule.id}|${dr}|${dc}`;
    if (ruleCalcs.has(k)) return ruleCalcs.get(k);
    // Evaluate in a scratch cell far outside the sheet, reading the live workbook
    const scratch = new Calc({ sheets: () => wb.sheets(), input: (id, r, c) => (id === "__rule" ? "=" + moved : calc.value(id, r, c) === null ? wb.input(id, r, c) : valueInput(calc.value(id, r, c))), extent: extentOf });
    const sheets = scratch.sheetsOf;
    scratch.sheetsOf = () => [...sheets(), { id: "__rule", name: wb.sheet(activeId).get("name") }];
    let res = false;
    try {
      // References without a sheet are read from the rule's own sheet
      const own = wb.sheet(activeId).get("name");
      const qualified = mapRefs(moved, (ref) => (ref.sheet ? undefined : `${quoteSheet(own)}!${ref.text}`));
      scratch.inputOf = (id, r, c) => (id === "__rule" ? "=" + qualified : valueInput(calc.value(id, r, c)));
      const v = scratch.value("__rule", rg.r1 + dr, rg.c1 + dc);
      res = v === true || (typeof v === "number" && v !== 0);
    } catch { res = false; }
    ruleCalcs.set(k, res);
    return res;
  }
  const valueInput = (v) => (v === null || v === undefined ? undefined : isError(v) ? undefined : typeof v === "string" ? "'" + v : String(v));

  const view = {
    cell: (r, c) => cellView(activeId, r, c),
    colWidth: (c) => (preview && preview.axis === "col" && preview.index === c ? preview.size : wb.colWidth(activeId, c)),
    rowHeight: (r) => (filterHidden.has(r) ? 0 : preview && preview.axis === "row" && preview.index === r ? preview.size : wb.rowHeight(activeId, r)),
    merges: () => mergesCache || (mergesCache = wb.merges(activeId)),
    freeze: () => wb.freeze(activeId),
    rows: () => (dimCache || (dimCache = dims())).rows,
    cols: () => (dimCache || (dimCache = dims())).cols,
    remote: () => peersHere,
    filter: () => {
      const f = wb.filter(activeId);
      return f ? { range: f.range, active: new Set(Object.keys(f.hide || {}).filter((k) => (f.hide[k] || []).length).map(Number)) } : null;
    },
    spill: (r, c) => {
      const anchor = calc.spill(activeId, r, c) || (calc.spillsBy.get(calc.k(activeId, r, c)) ? { r, c } : null);
      if (!anchor) return null;
      const area = calc.spillAreas.get(calc.k(activeId, anchor.r, anchor.c));
      return area && calc.spillsBy.get(calc.k(activeId, anchor.r, anchor.c)) ? { r1: area.r1, c1: area.c1, r2: area.r2, c2: area.c2 } : null;
    },
  };
  let mergesCache = null;
  let peersHere = [];

  // ---------- layout ----------
  element.classList.add("sx");
  if (readOnly) element.classList.add("sx-readonly");
  const toolbar = h("div", { class: "sx-toolbar", role: "toolbar", "aria-label": "Formatting" });
  const nameBox = h("input", { class: "sx-namebox", "aria-label": "Cell or range (type one to go there)", spellcheck: "false", autocomplete: "off" });
  const fxBtn = h("button", { type: "button", class: "sx-fx", title: "Insert a function", "aria-label": "Insert a function" }, [icon("function", 16)]);
  const bar = h("textarea", { class: "sx-bar", rows: 1, "aria-label": "Formula bar: the selected cell's contents", spellcheck: "false", autocomplete: "off" });
  const formulaRow = h("div", { class: "sx-formula" }, [nameBox, fxBtn, h("div", { class: "sx-bar-wrap" }, [bar])]);
  const gridHost = h("div", { class: "sx-grid" });
  const side = h("aside", { class: "sx-side", hidden: true, "aria-label": "Panel" });
  const body = h("div", { class: "sx-body" }, [gridHost, side]);
  const tabs = h("div", { class: "sx-tabs", role: "tablist", "aria-label": "Sheets" });
  const statusSel = h("div", { class: "sx-stats", "aria-live": "polite" });
  const zoomLabel = h("button", { type: "button", class: "sx-zoom-label", title: "Reset zoom" });
  const statusBar = h("div", { class: "sx-status" }, [
    statusSel, h("span", { class: "sx-spacer" }),
    h("button", { type: "button", class: "sx-icon", "aria-label": "Zoom out", onclick: () => setZoom(grid.zoom - 0.1) }, [icon("zoomOut")]),
    zoomLabel,
    h("button", { type: "button", class: "sx-icon", "aria-label": "Zoom in", onclick: () => setZoom(grid.zoom + 0.1) }, [icon("zoomIn")]),
  ]);
  const keys = h("textarea", { class: "sx-keys", "aria-label": "Spreadsheet. Arrow keys move, Enter or F2 edits, type to replace.", autocomplete: "off", spellcheck: "false" });
  const editor = h("textarea", { class: "sx-editor", hidden: true, "aria-label": "Cell contents", spellcheck: "false", autocomplete: "off" });
  const suggest = h("div", { class: "sx-suggest", role: "listbox", hidden: true });
  const hint = h("div", { class: "sx-hint", hidden: true });
  const tip = h("div", { class: "sx-tip", hidden: true });
  const live = h("div", { class: "sx-live", "aria-live": "polite" });
  element.replaceChildren(toolbar, formulaRow, body, h("div", { class: "sx-bottom" }, [tabs, statusBar]), keys, live);
  gridHost.append(editor, suggest, hint, tip);

  const grid = new Grid(gridHost, view, {
    select: (sel) => onSelect(sel),
    focus: () => { tabStart = null; focusGrid(); },
    readOnly: () => readOnly,
    contextmenu: (e) => cellMenu(e),
    pointing: () => pointable(),
    point: (rg, dragging) => insertPointed(rg, dragging),
    pointDone: () => editorEl().focus(),
    commit: () => commitEdit(),
    resizePreview: (axis, index, size) => { preview = { axis, index, size }; grid.layout(); },
    resize: (axis, index, size) => { preview = null; resizeDims(axis, index, size); },
    autofit: (axis, index) => autofit(axis, index),
    fill: (src, to) => fillFrom(src, to),
    fillDouble: () => fillDownToData(),
    dblclick: (r, c) => { if (!readOnly) startEdit(null, { caret: "end" }); },
    filterButton: (c, at) => filterMenu(c, at),
    listButton: (r, c, rect) => listMenu(r, c, rect),
    hover: (hit, e) => hover(hit, e),
    zoom: (z) => setZoom(z),
    scroll: () => { positionEditor(); hideTip(); },
    placeOverlays: () => { charts && charts.place(); positionEditor(); },
    drawn: () => {},
  });

  // ---------- sheets ----------
  function setActive(id, { keepSel = false } = {}) {
    if (!wb.sheet(id)) return;
    if (activeId && grid) selections.set(activeId, { ...grid.sel });
    if (editing) commitEdit({ move: false });
    activeId = id;
    mergesCache = null;
    dimCache = null;
    refreshSheetState();
    grid.layout();
    const sel = keepSel ? grid.sel : selections.get(id) || { r1: 0, c1: 0, r2: 0, c2: 0, ar: 0, ac: 0 };
    grid.scroller.scrollTop = 0;
    grid.scroller.scrollLeft = 0;
    grid.select(sel);
    drawTabs();
    charts && charts.render();
    closeSide("chart");
    // Clicking a tab (or +) leaves the keyboard on the grid, ready to type
    focusGrid();
  }
  function refreshSheetState() {
    shownCache.clear();
    ruleCalcs.clear();
    const e = extentOf(activeId);
    rulesPrep = prepareRules(wb.items(activeId, "rules"), (r, c) => calc.value(activeId, r, c), { rows: Math.max(e.rows, 1), cols: Math.max(e.cols, 1) });
    validations = wb.items(activeId, "validation").map((v) => ({ ...v, rg: parseRange(v.range || "") }));
    filterHidden = computeFilter();
  }
  function computeFilter() {
    const f = wb.filter(activeId);
    const out = new Set();
    if (!f) return out;
    const rg = parseRange(f.range || "");
    if (!rg) return out;
    const hide = f.hide || {};
    const cols = Object.keys(hide).filter((c) => (hide[c] || []).length).map(Number);
    if (!cols.length) return out;
    const last = Math.min(rg.r2, extentOf(activeId).rows - 1);
    for (let r = rg.r1 + 1; r <= last; r++) {
      for (const c of cols) {
        const text = display(calc.value(activeId, r, c), (wb.style(activeId, r, c) || {}).nf).text;
        if (hide[c].includes(text)) { out.add(r); break; }
      }
    }
    return out;
  }

  // ---------- tabs ----------
  function drawTabs() {
    const list = wb.sheets();
    const add = h("button", { type: "button", class: "sx-tab-add", title: "Add a sheet", "aria-label": "Add a sheet", onclick: () => { if (readOnly) return; const id = wb.addSheet(null, { at: list.findIndex((s) => s.id === activeId) + 1, origin: LOCAL }); setActive(id); } }, [icon("plus")]);
    const all = h("button", { type: "button", class: "sx-tab-all", title: "All sheets", "aria-label": "All sheets", onclick: (e) => allSheetsMenu(e.currentTarget) }, [icon("list")]);
    const buttons = list.filter((s) => !s.hidden).map((s) => {
      const b = h("button", { type: "button", role: "tab", class: "sx-tab" + (s.id === activeId ? " on" : ""), "aria-selected": String(s.id === activeId), draggable: readOnly ? null : "true", title: s.name }, [
        s.color ? h("span", { class: "sx-tab-color", style: { background: s.color } }) : null,
        h("span", { class: "sx-tab-name", text: s.name }),
      ]);
      b.addEventListener("click", () => { if (s.id !== activeId) setActive(s.id); });
      b.addEventListener("dblclick", () => { if (!readOnly) renameTab(b, s); });
      b.addEventListener("contextmenu", (e) => { e.preventDefault(); if (s.id !== activeId) setActive(s.id); tabMenu(b, s); });
      b.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/x-kowari-sheet", s.id); e.dataTransfer.effectAllowed = "move"; });
      b.addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("text/x-kowari-sheet")) { e.preventDefault(); b.classList.add("drop"); } });
      b.addEventListener("dragleave", () => b.classList.remove("drop"));
      b.addEventListener("drop", (e) => {
        e.preventDefault();
        b.classList.remove("drop");
        const moving = e.dataTransfer.getData("text/x-kowari-sheet");
        if (moving && moving !== s.id) wb.moveSheet(moving, wb.sheets().findIndex((x) => x.id === s.id), LOCAL);
      });
      return b;
    });
    tabs.replaceChildren(add, all, h("div", { class: "sx-tab-list" }, buttons));
    const on = tabs.querySelector(".sx-tab.on");
    if (on) on.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function renameTab(b, s) {
    const input = h("input", { class: "sx-tab-input", value: s.name, maxlength: "31", "aria-label": "Sheet name" });
    b.replaceChildren(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      if (save && input.value.trim() && input.value.trim() !== s.name) {
        try { wb.renameSheet(s.id, input.value, LOCAL); } catch (err) { toast(err.message); }
      }
      drawTabs();
      focusGrid();
    };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); e.stopPropagation(); });
    input.addEventListener("blur", () => finish(true));
  }
  function tabMenu(anchor, s) {
    const visible = wb.sheets().filter((x) => !x.hidden);
    const i = wb.sheets().findIndex((x) => x.id === s.id);
    menu(anchor, [
      { label: "Rename", disabled: readOnly, run: () => renameTab(tabs.querySelector(".sx-tab.on"), s) },
      { label: "Duplicate", disabled: readOnly, run: () => setActive(wb.duplicateSheet(s.id, LOCAL)) },
      { label: "Move left", disabled: readOnly || i === 0, run: () => wb.moveSheet(s.id, i - 1, LOCAL) },
      { label: "Move right", disabled: readOnly || i === wb.sheets().length - 1, run: () => wb.moveSheet(s.id, i + 1, LOCAL) },
      { label: "Tab colour", disabled: readOnly, sub: () => colorGrid((c) => wb.setSheetProp(s.id, "color", c, LOCAL), true) },
      { label: "Hide", disabled: readOnly || visible.length <= 1, run: () => { const next = visible.find((x) => x.id !== s.id); wb.setSheetProp(s.id, "hidden", true, LOCAL); setActive(next.id); } },
      "-",
      { label: "Delete", danger: true, disabled: readOnly || wb.sheets().length <= 1, run: () => confirmBox(`Delete the sheet “${s.name}”? Formulas that use it will show #REF!. You can undo this.`, "Delete sheet", () => { const next = visible.find((x) => x.id !== s.id) || wb.sheets().find((x) => x.id !== s.id); wb.deleteSheet(s.id, LOCAL); setActive(next.id); }) },
    ]);
  }
  function allSheetsMenu(anchor) {
    menu(anchor, wb.sheets().map((s) => ({
      label: s.name + (s.hidden ? " (hidden)" : ""), checked: s.id === activeId,
      run: () => { if (s.hidden && !readOnly) wb.setSheetProp(s.id, "hidden", null, LOCAL); setActive(s.id); },
    })));
  }

  // ---------- selection ----------
  function onSelect(sel) {
    reach = { rows: Math.max(reach.rows, sel.r2 + 1), cols: Math.max(reach.cols, sel.c2 + 1) };
    const d = dims();
    if (d.rows !== view.rows() || d.cols !== view.cols()) { dimCache = d; grid.layout(); }
    if (!editing) showBar();
    nameBox.value = sel.r1 === sel.r2 && sel.c1 === sel.c2 ? a1(sel.ar, sel.ac) : sel.whole === "col" ? `${colName(sel.c1)}:${colName(sel.c2)}` : sel.whole === "row" ? `${sel.r1 + 1}:${sel.r2 + 1}` : `${a1(sel.r1, sel.c1)}:${a1(sel.r2, sel.c2)}`;
    sendSel(sel);
    updateToolbarState();
    updateStats();
    const cell = cellView(activeId, sel.ar, sel.ac);
    announce(`${a1(sel.ar, sel.ac)}${cell && cell.text ? ", " + cell.text : ", empty"}`);
  }
  function showBar() {
    const input = wb.input(activeId, grid.sel.ar, grid.sel.ac);
    const spill = calc.spill(activeId, grid.sel.ar, grid.sel.ac);
    bar.value = input !== undefined ? input : spill ? wb.input(activeId, spill.r, spill.c) || "" : "";
    bar.classList.toggle("ghost", input === undefined && Boolean(spill));
    bar.readOnly = readOnly;
    sizeBar();
  }
  function sizeBar() {
    bar.style.height = "auto";
    bar.style.height = Math.min(120, Math.max(30, bar.scrollHeight)) + "px";
  }
  const sendSel = throttle((sel) => provider.awareness.setLocalStateField("sel", { sheet: activeId, r1: sel.r1, c1: sel.c1, r2: sel.r2, c2: sel.c2 }), 80);
  function announce(text) { live.textContent = text; onAnnounce && onAnnounce(text); }
  function focusGrid() {
    if (document.activeElement !== keys) keys.focus({ preventScroll: true });
  }
  const selRange = () => grid.expand(grid.sel);
  const isWhole = () => grid.sel.whole;

  // Within the used area: a whole-column selection only reaches the last used row
  function usedSel() {
    const s = selRange();
    const e = extentOf(activeId);
    return { ...s, r2: Math.min(s.r2, Math.max(s.r1, e.rows - 1)), c2: Math.min(s.c2, Math.max(s.c1, e.cols - 1)) };
  }

  // ---------- presence ----------
  function peers() {
    const list = [];
    provider.awareness.getStates().forEach((st, id) => { if (id !== provider.awareness.clientID && st.user) list.push({ clientId: id, ...st.user, sel: st.sel }); });
    return list;
  }
  provider.awareness.on("change", () => {
    const list = peers();
    peersHere = list.filter((p) => p.sel && p.sel.sheet === activeId).map((p) => ({ color: p.color, name: p.name, sel: p.sel }));
    // The header shows each person once, even with the spreadsheet open in two tabs
    const seen = new Set();
    onPeers && onPeers(list.filter((p) => (seen.has(p.id) ? false : seen.add(p.id))));
    grid.draw();
  });

  // ---------- reacting to changes (mine and everyone else's) ----------
  let structural = false;
  ydoc.getMap("workbook").observeDeep((events, tx) => {
    let layout = false, rules = false, chartsChanged = false, tabsChanged = false;
    const changed = [];
    for (const ev of events) {
      const path = ev.path; // e.g. ["sheets", id, "cells"]
      if (path.length < 2) { structural = true; tabsChanged = true; continue; } // sheets added, removed or reordered
      const id = path[1];
      if (path.length === 2) { // a sheet's own properties: name, colour, hidden, freeze, filter, or a new sub-map
        for (const k of ev.keysChanged || []) {
          if (k === "name") structural = true;
          if (["name", "color", "hidden"].includes(k)) tabsChanged = true;
          if (k === "freeze" || k === "filter") layout = true;
          if (k === "filter") rules = true;
          if (k === "charts") chartsChanged = true;
        }
        continue;
      }
      const sub = path[2];
      if (sub === "cells") {
        for (const k of ev.keysChanged) { const { r, c } = unkey(k); changed.push([id, r, c]); }
        extents.delete(id);
      } else if (sub === "styles") { extents.delete(id); if (id === activeId) shownCache.clear(); }
      else if (sub === "notes") { if (id === activeId) shownCache.clear(); }
      else if (sub === "cols" || sub === "rows") { if (id === activeId) layout = true; }
      else if (sub === "merges") { if (id === activeId) { mergesCache = null; layout = true; } extents.delete(id); }
      else if (sub === "charts") chartsChanged = true;
      else if (sub === "rules" || sub === "validation") { if (id === activeId) rules = true; }
    }
    if (structural) {
      structural = false;
      extents.clear();
      calc.reset();
      primeAll();
      if (!wb.sheet(activeId)) { const first = wb.sheets().find((s) => !s.hidden) || wb.sheets()[0]; if (first) setActive(first.id); }
    } else if (changed.length) {
      for (const [id, r, c] of changed) calc.changed(id, r, c);
      calc.recalc();
    }
    shownCache.clear();
    ruleCalcs.clear();
    if (changed.length || rules || layout) {
      const prevHidden = filterHidden.size;
      refreshSheetState();
      if (filterHidden.size !== prevHidden) layout = true;
    }
    const d = dims();
    if (dimCache && (d.rows !== dimCache.rows || d.cols !== dimCache.cols)) layout = true;
    dimCache = d;
    if (layout) grid.layout(); else grid.draw();
    if (tabsChanged) drawTabs();
    if (!editing) showBar();
    updateStats();
    updateToolbarState();
    charts && charts.refresh(chartsChanged);
    if (findState) findState.stale = true;
    // Keep "last edited" fresh for the documents list
    if (tx.origin === LOCAL) onTitle && onTitle("edited");
  });

  // ---------- editing ----------
  let editing = null; // { r, c, original, fromBar, enterMode, pointRange: { start, end } | null }
  const editorEl = () => (editing && editing.fromBar ? bar : editor);
  function startEdit(text, { caret = "end", fromBar = false } = {}) {
    if (readOnly || editing) return;
    const { ar: r, ac: c } = grid.sel;
    // A spilled cell can't be typed over without blocking its formula: allowed, as in Excel (shows #SPILL!)
    const original = wb.input(activeId, r, c) ?? "";
    editing = { r, c, original, fromBar, enterMode: text !== null, pointRange: null, sheet: activeId };
    const value = text !== null ? text : original;
    editor.value = value;
    bar.value = value;
    grid.editing = true;
    if (!fromBar) {
      editor.hidden = false;
      const st = wb.style(activeId, r, c) || {};
      editor.style.fontWeight = st.b ? "700" : "";
      editor.style.fontStyle = st.i ? "italic" : "";
      editor.style.fontSize = `${(st.fs || 11) * (4 / 3) * grid.zoom}px`;
      editor.style.fontFamily = st.ff ? `${st.ff}, Arial, sans-serif` : "";
      editor.style.textAlign = st.ha || "";
      editor.style.color = st.fc || "";
      editor.style.background = st.bg || "";
      positionEditor();
      editor.focus({ preventScroll: true });
      const end = editor.value.length;
      if (caret === "end") editor.setSelectionRange(end, end); else editor.select();
    }
    grid.draw();
    onEditInput();
  }
  function positionEditor() {
    if (!editing || editing.fromBar || editing.sheet !== activeId) { if (editing && editing.sheet !== activeId) editor.hidden = true; return; }
    editor.hidden = false;
    const rect = grid.cellRect(editing.r, editing.c);
    editor.style.left = `${rect.x}px`;
    editor.style.top = `${rect.y}px`;
    editor.style.minWidth = `${rect.w + 1}px`;
    editor.style.minHeight = `${rect.h + 1}px`;
    // Grow to fit the text, up to the edge of the grid
    editor.style.width = `${rect.w + 1}px`;
    editor.style.height = `${rect.h + 1}px`;
    const maxW = grid.w - rect.x - 4;
    editor.style.width = `${Math.max(rect.w + 1, Math.min(maxW, editor.scrollWidth + 8))}px`;
    editor.style.height = `${Math.max(rect.h + 1, Math.min(grid.h - rect.y - 4, editor.scrollHeight))}px`;
  }
  function onEditInput() {
    if (!editing) return;
    const el = editorEl();
    const other = el === bar ? editor : bar;
    other.value = el.value;
    positionEditor();
    sizeBar();
    const text = el.value;
    // Highlight the references in a formula
    if (text[0] === "=") {
      const here = wb.sheet(activeId).get("name").toLowerCase();
      grid.refs = refsIn(text.slice(1)).map((ref) => {
        const [p, q] = [ref.parts[0], ref.parts[1] || ref.parts[0]];
        const r1 = p.row ?? 0, r2 = q.row ?? MAX_ROWS - 1, c1 = p.col ?? 0, c2 = q.col ?? MAX_COLS - 1;
        return { r1: Math.min(r1, r2), r2: Math.max(r1, r2), c1: Math.min(c1, c2), c2: Math.max(c1, c2), sheet: ref.sheet, here: !ref.sheet || ref.sheet.toLowerCase() === here, pointing: false };
      }).filter((x) => x.here);
      if (editing.pointRange) grid.refs.forEach((x) => { x.pointing = true; });
    } else grid.refs = [];
    grid.draw();
    showSuggestions();
  }
  editor.addEventListener("input", () => { if (editing) editing.pointRange = null; onEditInput(); });
  bar.addEventListener("input", () => {
    if (!editing) { if (readOnly) return; startEdit(bar.value, { fromBar: true }); return; }
    editing.pointRange = null;
    onEditInput();
  });
  bar.addEventListener("focus", () => { if (!editing && !readOnly) { editing = null; } });
  bar.addEventListener("keydown", (e) => editKeys(e, bar));
  editor.addEventListener("keydown", (e) => editKeys(e, editor));
  editor.addEventListener("blur", () => setTimeout(() => {
    // Clicking the formula bar, a menu or a suggestion keeps the edit going; clicking away commits it
    if (editing && !editing.fromBar && document.activeElement !== editor && document.activeElement !== bar && !suggest.contains(document.activeElement) && !element.querySelector(".sx-menu")) commitEdit({ move: false });
  }, 0));
  bar.addEventListener("blur", () => setTimeout(() => {
    if (editing && editing.fromBar && document.activeElement !== bar && document.activeElement !== editor && !suggest.contains(document.activeElement)) commitEdit({ move: false });
  }, 0));
  bar.addEventListener("mousedown", () => {
    if (!editing && !readOnly) { setTimeout(() => { if (document.activeElement === bar) startEdit(bar.value, { fromBar: true }); }, 0); }
  });

  function pointable() {
    if (!editing) return false;
    const el = editorEl();
    if (el.value[0] !== "=") return false;
    if (editing.pointRange) return true;
    return POINTABLE.test(el.value.slice(0, el.selectionStart)) && el.selectionStart === el.selectionEnd;
  }
  // Clicking (or arrowing to) cells while typing a formula puts their address in it
  function insertPointed(rg, dragging) {
    const el = editorEl();
    const sheetName = wb.sheet(activeId).get("name");
    const prefix = editing.sheet !== activeId ? quoteSheet(sheetName) + "!" : "";
    const text = prefix + (rg.r1 === rg.r2 && rg.c1 === rg.c2 ? a1(rg.r1, rg.c1) : `${a1(rg.r1, rg.c1)}:${a1(rg.r2, rg.c2)}`);
    let start, end;
    if (editing.pointRange) ({ start, end } = editing.pointRange);
    else { start = el.selectionStart; end = el.selectionEnd; }
    el.value = el.value.slice(0, start) + text + el.value.slice(end);
    editing.pointRange = { start, end: start + text.length, at: { r: rg.r2, c: rg.c2 }, from: { r: rg.r1, c: rg.c1 } };
    el.setSelectionRange(start + text.length, start + text.length);
    onEditInput();
    if (!dragging) el.focus({ preventScroll: true });
  }

  function editKeys(e, el) {
    if (!editing) {
      if (el === bar && e.key === "Enter" && !e.altKey) { e.preventDefault(); focusGrid(); }
      if (el === bar && e.key === "Escape") { showBar(); focusGrid(); }
      return;
    }
    if (!suggest.hidden && suggestKeys(e)) return;
    const arrows = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (e.key === "Enter" && (e.altKey || (e.ctrlKey && !isMac))) {
      // A line break inside the cell
      e.preventDefault();
      const s = el.selectionStart;
      el.value = el.value.slice(0, s) + "\n" + el.value.slice(el.selectionEnd);
      el.setSelectionRange(s + 1, s + 1);
      onEditInput();
      return;
    }
    if (e.key === "Enter") { e.preventDefault(); commitEdit({ move: e.shiftKey ? [-1, 0] : enterMove(editing.c), fillSelection: mod(e) }); return; }
    if (e.key === "Tab") { e.preventDefault(); if (tabStart === null) tabStart = editing.c; commitEdit({ move: e.shiftKey ? [0, -1] : [0, 1] }); return; }
    if (e.key === "Escape") { e.preventDefault(); cancelEdit(); return; }
    if (e.key === "F2") { e.preventDefault(); editing.enterMode = !editing.enterMode; return; }
    if (e.key === "F4" && el.value[0] === "=") { e.preventDefault(); cycleAbsolute(el); return; }
    if (arrows[e.key] && editing.enterMode && !e.altKey) {
      // Point mode: arrows pick a cell for the formula; otherwise they finish the entry and move
      if (pointable()) {
        e.preventDefault();
        const [dr, dc] = arrows[e.key];
        const base = editing.pointRange ? editing.pointRange.at : { r: editing.r, c: editing.c };
        const from = editing.pointRange && e.shiftKey ? editing.pointRange.from : null;
        const r = Math.max(0, base.r + dr), c = Math.max(0, base.c + dc);
        const rg = from ? { r1: Math.min(from.r, r), c1: Math.min(from.c, c), r2: Math.max(from.r, r), c2: Math.max(from.c, c) } : { r1: r, c1: c, r2: r, c2: c };
        insertPointed(rg, false);
        if (from) editing.pointRange.from = from;
        editing.pointRange.at = { r, c };
        grid.reveal(r, c);
        return;
      }
      if (el === editor) { e.preventDefault(); commitEdit({ move: arrows[e.key] }); }
    }
  }
  // F4: A1 → $A$1 → A$1 → $A1 → A1 for the reference at the caret
  function cycleAbsolute(el) {
    const pos = el.selectionStart;
    const text = el.value;
    const re = /\$?[A-Za-z]{1,3}\$?\d{1,7}/g;
    let m;
    while ((m = re.exec(text))) {
      if (pos >= m.index && pos <= m.index + m[0].length) {
        const bare = m[0].replace(/\$/g, "");
        const [, col, row] = /^([A-Za-z]+)(\d+)$/.exec(bare);
        const states = [`${col}${row}`, `$${col}$${row}`, `${col}$${row}`, `$${col}${row}`];
        const next = states[(states.indexOf(m[0]) + 1) % 4];
        el.value = text.slice(0, m.index) + next + text.slice(m.index + m[0].length);
        el.setSelectionRange(m.index + next.length, m.index + next.length);
        onEditInput();
        return;
      }
    }
  }
  function cancelEdit() {
    if (!editing) return;
    const back = editing.sheet;
    editing = null;
    finishEditUi();
    if (back !== activeId) setActive(back);
    showBar();
    focusGrid();
  }
  function finishEditUi() {
    editor.hidden = true;
    grid.editing = false;
    grid.refs = [];
    suggest.hidden = true;
    hint.hidden = true;
    grid.draw();
  }
  function commitEdit({ move = [1, 0], fillSelection = false } = {}) {
    if (!editing) return;
    const { r, c, original, sheet } = editing;
    let text = editorEl().value;
    editing = null;
    finishEditUi();
    if (sheet !== activeId) setActive(sheet);
    if (text[0] === "=" && text.length > 1) text = "=" + canonicalSheets(tidyFormula(text.slice(1)), (name) => { const x = wb.sheetByName(name); return x ? x.name : null; });
    if (text !== original) {
      const read = readInput(text);
      const style = wb.style(sheet, r, c) || {};
      const change = { r, c, input: text };
      // "12%", "GH₵1,200", "14/12/2026" give the cell its format, as Excel does
      if (read.kind === "number" && read.format && !style.nf) change.style = { nf: read.format };
      const changes = [change];
      if (fillSelection) {
        // Ctrl+Enter: the same entry in every selected cell (formulas move with each cell)
        const s = selRange();
        changes.length = 0;
        for (let rr = s.r1; rr <= s.r2; rr++) for (let cc = s.c1; cc <= s.c2; cc++) changes.push({ ...change, r: rr, c: cc, input: text[0] === "=" ? "=" + moveFormula(text.slice(1), rr - r, cc - c) : text });
      }
      wb.setCells(sheet, changes, LOCAL);
      validateEntry(r, c);
    }
    if (move && !fillSelection) moveActive(move[0], move[1]);
    showBar();
    focusGrid();
  }
  function validateEntry(r, c) {
    const v = validations.find((x) => x.rg && r >= x.rg.r1 && r <= x.rg.r2 && c >= x.rg.c1 && c <= x.rg.c2);
    const cell = cellView(activeId, r, c);
    if (v && cell && cell.invalid) toast(`“${cell.text}” isn't one of this cell's choices: ${listItems(v).slice(0, 6).join(", ")}${listItems(v).length > 6 ? "…" : ""}`);
  }

  // Typing a row with Tab, Tab… then Enter goes back to the column the row started in, as in Excel
  let tabStart = null;
  function enterMove(c) {
    const back = tabStart === null ? 0 : tabStart - c;
    tabStart = null;
    return [1, back];
  }

  // ---------- formula suggestions ----------
  let suggestions = [];
  let suggestIndex = 0;
  const allNames = functionNames();
  function showSuggestions() {
    const el = editorEl();
    const before = el.value.slice(0, el.selectionStart);
    if (el.value[0] !== "=") { suggest.hidden = true; hint.hidden = true; return; }
    const word = typingName(before);
    suggestions = word && word.length >= 1 && !/^[A-Za-z]{1,3}\d/.test(word)
      ? allNames.filter((n) => n.startsWith(word.toUpperCase())).sort((a, b) => (FUNCTION_HELP[b] ? 1 : 0) - (FUNCTION_HELP[a] ? 1 : 0) || a.length - b.length || a.localeCompare(b)).slice(0, 8)
      : [];
    suggestIndex = 0;
    const anchor = editing && !editing.fromBar ? editor : bar;
    const hostRect = gridHost.getBoundingClientRect();
    const r = anchor.getBoundingClientRect();
    const left = Math.max(4, Math.min(r.left - hostRect.left, hostRect.width - 320));
    const top = anchor === bar ? 2 : r.bottom - hostRect.top + 2;
    if (suggestions.length) {
      suggest.replaceChildren(...suggestions.map((name, i) => {
        const help = FUNCTION_HELP[name];
        const item = h("div", { class: "sx-suggest-item" + (i === suggestIndex ? " on" : ""), role: "option", "aria-selected": String(i === suggestIndex), tabindex: "-1" }, [
          h("b", { text: name }), help ? h("span", { text: help.about }) : null,
        ]);
        item.addEventListener("mousedown", (e) => { e.preventDefault(); acceptSuggestion(i); });
        return item;
      }));
      Object.assign(suggest.style, { left: `${left}px`, top: `${top}px` });
      suggest.hidden = false;
    } else suggest.hidden = true;
    // Argument hint for the function the caret is inside
    const call = activeCall(before.slice(1));
    const help = call && FUNCTION_HELP[call.name];
    if (help && suggest.hidden) {
      const args = help.args ? help.args.split(", ") : [];
      hint.replaceChildren(h("span", { class: "sx-hint-sig" }, [
        h("b", { text: call.name }), "(",
        ...args.flatMap((a, i) => [i ? ", " : "", h("span", { class: i === Math.min(call.index, args.length - 1) || (a.includes("…") && call.index >= i) ? "on" : "", text: a })]), ")",
      ]), h("span", { class: "sx-hint-about", text: help.about }));
      Object.assign(hint.style, { left: `${left}px`, top: `${top}px` });
      hint.hidden = false;
    } else hint.hidden = true;
  }
  function suggestKeys(e) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      suggestIndex = (suggestIndex + (e.key === "ArrowDown" ? 1 : -1) + suggestions.length) % suggestions.length;
      [...suggest.children].forEach((c, i) => { c.classList.toggle("on", i === suggestIndex); c.setAttribute("aria-selected", String(i === suggestIndex)); });
      return true;
    }
    if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) { e.preventDefault(); acceptSuggestion(suggestIndex); return true; }
    if (e.key === "Escape") { e.preventDefault(); suggest.hidden = true; return true; }
    return false;
  }
  function acceptSuggestion(i) {
    const el = editorEl();
    const name = suggestions[i];
    if (!name) return;
    const pos = el.selectionStart;
    const before = el.value.slice(0, pos);
    const word = typingName(before) || "";
    const start = pos - word.length;
    const after = el.value.slice(pos);
    const insert = after.startsWith("(") ? name : name + "(";
    el.value = el.value.slice(0, start) + insert + after;
    el.setSelectionRange(start + insert.length, start + insert.length);
    el.focus();
    onEditInput();
  }
  fxBtn.addEventListener("click", () => functionPicker());
  function functionPicker() {
    if (readOnly) return;
    const groups = {};
    for (const [name, help] of Object.entries(FUNCTION_HELP)) (groups[help.group] = groups[help.group] || []).push(name);
    const search = h("input", { class: "sx-input", placeholder: `Search ${allNames.length} functions`, "aria-label": "Search functions" });
    const list = h("div", { class: "sx-fn-list" });
    const render = () => {
      const q = search.value.trim().toUpperCase();
      const names = q ? allNames.filter((n) => n.includes(q) || (FUNCTION_HELP[n] && FUNCTION_HELP[n].about.toUpperCase().includes(q))).slice(0, 80) : null;
      const section = (title, items) => [h("div", { class: "sx-fn-group", text: title }), ...items.map((n) => {
        const help = FUNCTION_HELP[n];
        const b = h("button", { type: "button", class: "sx-fn" }, [h("b", { text: n }), h("span", { class: "sx-fn-args", text: help ? `(${help.args})` : "" }), help ? h("span", { class: "sx-fn-about", text: help.about }) : null]);
        b.addEventListener("click", () => {
          closeSide("functions");
          const cur = wb.input(activeId, grid.sel.ar, grid.sel.ac);
          if (editing && editorEl().value[0] === "=") {
            const el = editorEl();
            const s = el.selectionStart;
            el.value = el.value.slice(0, s) + n + "(" + el.value.slice(el.selectionEnd);
            el.setSelectionRange(s + n.length + 1, s + n.length + 1);
            el.focus();
            onEditInput();
          } else {
            startEdit(cur && cur[0] === "=" ? cur : `=${n}(`, { caret: "end" });
          }
        });
        return b;
      })];
      list.replaceChildren(...(names ? section(names.length ? "Matches" : "No matches", names) : Object.entries(groups).flatMap(([g, items]) => section(g, items))));
    };
    search.addEventListener("input", render);
    render();
    openSide("functions", "Functions", [search, list]);
    search.focus();
  }

  // ---------- keyboard on the grid ----------
  function moveActive(dr, dc, extend = false, jump = false) {
    const s = grid.sel;
    const cur = extend ? { r: s.ar === s.r1 ? s.r2 : s.r1, c: s.ac === s.c1 ? s.c2 : s.c1 } : { r: s.ar, c: s.ac };
    // Skip hidden rows and columns, and step over merged cells
    let { r, c } = cur;
    const m = grid.mergeAt(r, c);
    if (m && !extend) { if (dr > 0) r = m.r2; if (dc > 0) c = m.c2; if (dr < 0) r = m.r1; if (dc < 0) c = m.c1; }
    if (jump) ({ r, c } = jumpEdge(r, c, dr, dc));
    else {
      r += dr; c += dc;
      while (dr && r > 0 && r < MAX_ROWS - 1 && view.rowHeight(r) === 0) r += dr;
      while (dc && c > 0 && c < MAX_COLS - 1 && view.colWidth(c) === 0) c += dc;
    }
    r = Math.max(0, Math.min(MAX_ROWS - 1, r));
    c = Math.max(0, Math.min(MAX_COLS - 1, c));
    reach = { rows: Math.max(reach.rows, r + 1), cols: Math.max(reach.cols, c + 1) };
    if (extend) grid.select({ r1: s.ar, c1: s.ac, r2: r, c2: c, ar: s.ar, ac: s.ac, focusR: r, focusC: c });
    else {
      const mm = grid.mergeAt(r, c);
      grid.select(mm ? { r1: mm.r1, c1: mm.c1, r2: mm.r1, c2: mm.c1 } : { r1: r, c1: c, r2: r, c2: c });
    }
  }
  // Ctrl+arrow: to the edge of the block of data, like Excel
  function jumpEdge(r, c, dr, dc) {
    const filled = (rr, cc) => rr >= 0 && cc >= 0 && wb.input(activeId, rr, cc) !== undefined;
    const e = extentOf(activeId);
    const limitR = dr > 0 ? Math.max(e.rows, r + 1) : 0, limitC = dc > 0 ? Math.max(e.cols, c + 1) : 0;
    const next = (rr, cc) => [rr + dr, cc + dc];
    let [nr, nc] = next(r, c);
    if (filled(r, c) && filled(nr, nc)) {
      while (filled(...next(nr, nc))) [nr, nc] = next(nr, nc);
      return { r: nr, c: nc };
    }
    while ((dr > 0 ? nr < limitR : dr < 0 ? nr > 0 : true) && (dc > 0 ? nc < limitC : dc < 0 ? nc > 0 : true) && !filled(nr, nc)) [nr, nc] = next(nr, nc);
    if (!filled(nr, nc)) return { r: dr > 0 ? Math.min(MAX_ROWS - 1, Math.max(r, e.rows)) : dr < 0 ? 0 : r, c: dc > 0 ? Math.min(MAX_COLS - 1, Math.max(c, e.cols)) : dc < 0 ? 0 : c };
    return { r: nr, c: nc };
  }
  keys.addEventListener("keydown", (e) => {
    if (editing) return;
    const k = e.key;
    const arrows = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const page = Math.max(1, Math.floor((grid.h - grid.hh) / (DEFAULT_ROW_HEIGHT * grid.zoom)) - 1);
    if (arrows[k]) {
      e.preventDefault();
      tabStart = null;
      if (e.altKey && k === "ArrowDown") { const cell = cellView(activeId, grid.sel.ar, grid.sel.ac); if (cell && cell.list) listMenu(grid.sel.ar, grid.sel.ac, grid.cellRect(grid.sel.ar, grid.sel.ac)); return; }
      moveActive(...arrows[k], e.shiftKey, mod(e));
      return;
    }
    if (k === "PageDown" || k === "PageUp") { e.preventDefault(); moveActive(k === "PageDown" ? page : -page, 0, e.shiftKey); return; }
    if (k === "Home") { e.preventDefault(); if (mod(e)) grid.select({ r1: 0, c1: 0, r2: 0, c2: 0 }); else moveActive(0, -grid.sel.ac, e.shiftKey); return; }
    if (k === "End" && mod(e)) { e.preventDefault(); const x = extentOf(activeId); grid.select({ r1: Math.max(0, x.rows - 1), c1: Math.max(0, x.cols - 1), r2: Math.max(0, x.rows - 1), c2: Math.max(0, x.cols - 1) }); return; }
    if (k === "Tab") { e.preventDefault(); if (tabStart === null && grid.sel.r1 === grid.sel.r2 && grid.sel.c1 === grid.sel.c2) tabStart = grid.sel.ac; moveWithin(0, e.shiftKey ? -1 : 1); return; }
    if (k === "Enter") {
      e.preventDefault();
      const s = grid.sel;
      if (s.r1 !== s.r2 || s.c1 !== s.c2) moveWithin(e.shiftKey ? -1 : 1, 0);
      else if (tabStart !== null && !e.shiftKey) { const [dr, dc] = enterMove(s.ac); moveActive(dr, dc); }
      else if (!readOnly) startEdit(null, { caret: "end" });
      return;
    }
    if (k === "F2") { e.preventDefault(); startEdit(null, { caret: "end" }); if (editing) editing.enterMode = false; return; }
    if (k === "Escape") { if (grid.marquee) { grid.marquee = null; clip = null; grid.draw(); } return; }
    if ((k === "Delete" || k === "Backspace") && !readOnly) { e.preventDefault(); clearCells(); return; }
    if (mod(e)) {
      const lower = k.toLowerCase();
      const actions = {
        z: () => (e.shiftKey ? redo() : doUndo()), y: () => redo(), b: () => toggleStyle("b"), i: () => toggleStyle("i"), u: () => toggleStyle("u"),
        5: () => toggleStyle("s"), a: () => selectAll(), d: () => fillDirection("down"), r: () => fillDirection("right"), f: () => openFind(false), h: () => openFind(true),
        ";": () => typeNow(e.shiftKey ? "time" : "date"), ":": () => typeNow("time"), "\\": () => clearFormats(), k: () => insertLink(),
        "=": () => setZoom(grid.zoom + 0.1), "+": () => setZoom(grid.zoom + 0.1), "-": () => setZoom(grid.zoom - 0.1), 0: () => setZoom(1), "/": () => shortcutsHelp(),
      };
      if (e.shiftKey && lower === "l") { e.preventDefault(); toggleFilter(); return; }
      if (e.altKey && lower === "m") { e.preventDefault(); editNote(); return; }
      if (e.code === "Space" && !e.shiftKey) { e.preventDefault(); selectWhole("col"); return; }
      if (actions[lower] && !(["d", "r", "b", "i", "u", "5", ";", ":", "\\", "k"].includes(lower) && readOnly)) { e.preventDefault(); actions[lower](); }
      return;
    }
    if (e.shiftKey && e.code === "Space") { e.preventDefault(); selectWhole("row"); return; }
    if (e.shiftKey && k === "F2" && !readOnly) { e.preventDefault(); editNote(); return; }
    if (k.length === 1 && !e.altKey && !readOnly) {
      // Typing replaces the cell
      e.preventDefault();
      startEdit(k, { caret: "end" });
    }
  });
  // Typing with an input method (Chinese, Japanese…) or a phone keyboard arrives as input, not keydown
  keys.addEventListener("input", () => {
    const text = keys.value;
    keys.value = "";
    if (text && !editing && !readOnly) startEdit(text, { caret: "end" });
  });
  // Enter/Tab inside a selected range walks through it
  function moveWithin(dr, dc) {
    const s = selRange();
    let r = grid.sel.ar + dr, c = grid.sel.ac + dc;
    if (dc) { if (c > s.c2) { c = s.c1; r++; } if (c < s.c1) { c = s.c2; r--; } if (r > s.r2) r = s.r1; if (r < s.r1) r = s.r2; }
    if (dr) { if (r > s.r2) { r = s.r1; c++; } if (r < s.r1) { r = s.r2; c--; } if (c > s.c2) c = s.c1; if (c < s.c1) c = s.c2; }
    if (s.r1 === s.r2 && s.c1 === s.c2) { moveActive(dr, dc); return; }
    grid.select({ ...grid.sel, ar: r, ac: c, focusR: r, focusC: c });
  }
  function selectAll() {
    // First Ctrl+A: the block of data around the cell; second: everything
    const s = grid.sel;
    const region = currentRegion(s.ar, s.ac);
    if (region && !(s.r1 === region.r1 && s.c1 === region.c1 && s.r2 === region.r2 && s.c2 === region.c2)) grid.select({ ...region, ar: s.ar, ac: s.ac });
    else grid.select({ r1: 0, c1: 0, r2: view.rows() - 1, c2: view.cols() - 1, ar: s.ar, ac: s.ac, whole: "all" }, { reveal: false });
  }
  function selectWhole(kind) {
    const s = grid.sel;
    if (kind === "col") grid.select({ r1: 0, r2: view.rows() - 1, c1: s.c1, c2: s.c2, ar: s.ar, ac: s.ac, whole: "col" }, { reveal: false });
    else grid.select({ r1: s.r1, r2: s.r2, c1: 0, c2: view.cols() - 1, ar: s.ar, ac: s.ac, whole: "row" }, { reveal: false });
  }
  // The block of filled cells connected to a cell (Excel's "current region")
  function currentRegion(r, c) {
    const filled = (rr, cc) => rr >= 0 && cc >= 0 && wb.input(activeId, rr, cc) !== undefined;
    let rg = { r1: r, c1: c, r2: r, c2: c };
    let grew = true;
    while (grew) {
      grew = false;
      const rowHas = (rr) => { for (let cc = Math.max(0, rg.c1 - 1); cc <= rg.c2 + 1; cc++) if (filled(rr, cc)) return true; return false; };
      const colHas = (cc) => { for (let rr = Math.max(0, rg.r1 - 1); rr <= rg.r2 + 1; rr++) if (filled(rr, cc)) return true; return false; };
      if (rg.r1 > 0 && rowHas(rg.r1 - 1)) { rg.r1--; grew = true; }
      if (rowHas(rg.r2 + 1)) { rg.r2++; grew = true; }
      if (rg.c1 > 0 && colHas(rg.c1 - 1)) { rg.c1--; grew = true; }
      if (colHas(rg.c2 + 1)) { rg.c2++; grew = true; }
      if (rg.r2 - rg.r1 > 100000) break;
    }
    return rg.r1 === rg.r2 && rg.c1 === rg.c2 && !filled(r, c) ? null : rg;
  }
  function typeNow(kind) {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    const text = kind === "time" ? `${p(d.getHours())}:${p(d.getMinutes())}` : `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
    if (editing) { const el = editorEl(); const s = el.selectionStart; el.value = el.value.slice(0, s) + text + el.value.slice(el.selectionEnd); onEditInput(); }
    else startEdit(text, { caret: "end" });
  }

  // ---------- changing cells ----------
  function eachCell(rg, fn) {
    for (let r = rg.r1; r <= rg.r2; r++) for (let c = rg.c1; c <= rg.c2; c++) fn(r, c);
  }
  // Cells with something in them inside a range (fast for whole columns)
  function filledIn(rg, which = ["cells"]) {
    const out = new Map();
    const m = wb.sheet(activeId);
    for (const name of which) m.get(name)?.forEach((_, k) => { const { r, c } = unkey(k); if (r >= rg.r1 && r <= rg.r2 && c >= rg.c1 && c <= rg.c2) out.set(k, { r, c }); });
    return [...out.values()];
  }
  function clearCells() {
    const changes = filledIn(selRange(), ["cells", "notes"]).map(({ r, c }) => ({ r, c, input: "" }));
    if (changes.length) wb.setCells(activeId, changes, LOCAL);
  }
  function clearFormats() {
    const changes = filledIn(selRange(), ["styles"]).map(({ r, c }) => ({ r, c, style: null }));
    if (changes.length) wb.setCells(activeId, changes, LOCAL);
  }
  function clearAll() {
    const changes = filledIn(selRange(), ["cells", "styles", "notes"]).map(({ r, c }) => ({ r, c, input: "", style: null, note: "" }));
    if (changes.length) wb.setCells(activeId, changes, LOCAL);
  }
  // Apply a style to the selection. Whole rows/columns: only cells that exist, plus the used area
  function applyStyle(patch) {
    if (readOnly) return;
    const s = isWhole() ? usedSel() : selRange();
    const changes = [];
    const size = (s.r2 - s.r1 + 1) * (s.c2 - s.c1 + 1);
    if (size > 200000) { toast("That's too many cells to format at once. Select fewer rows."); return; }
    eachCell(s, (r, c) => changes.push({ r, c, style: patch }));
    wb.setCells(activeId, changes, LOCAL);
  }
  function toggleStyle(k) {
    const st = wb.style(activeId, grid.sel.ar, grid.sel.ac) || {};
    applyStyle({ [k]: st[k] ? null : true });
  }
  function styleAt() { return wb.style(activeId, grid.sel.ar, grid.sel.ac) || {}; }

  // ---------- copy, cut, paste ----------
  let clip = null; // { sheet, range, cut, cells }
  function copyPayload(cut) {
    const s = isWhole() ? usedSel() : selRange();
    if ((s.r2 - s.r1 + 1) * (s.c2 - s.c1 + 1) > 300000) { toast("That's too much to copy at once."); return null; }
    const cells = [];
    const shown = [];
    for (let r = s.r1; r <= s.r2; r++) {
      const row = [], text = [];
      for (let c = s.c1; c <= s.c2; c++) {
        const cell = cellView(activeId, r, c);
        const input = wb.input(activeId, r, c);
        const style = wb.style(activeId, r, c);
        const note = wb.note(activeId, r, c);
        row.push({ input, style, note, text: cell ? cell.text : "", value: valueInput(calc.value(activeId, r, c)) });
        text.push(cell ? cell.text : "");
      }
      cells.push(row);
      shown.push(text);
    }
    const merges = wb.merges(activeId).filter((m) => m.r1 >= s.r1 && m.r2 <= s.r2 && m.c1 >= s.c1 && m.c2 <= s.c2).map((m) => ({ r1: m.r1 - s.r1, c1: m.c1 - s.c1, r2: m.r2 - s.r1, c2: m.c2 - s.c1 }));
    const widths = [];
    for (let c = s.c1; c <= s.c2; c++) widths.push(wb.colInfo(activeId, c));
    clip = { doc: docId, sheet: activeId, range: s, cut, cells, merges, widths, at: Date.now() };
    grid.marquee = s;
    grid.draw();
    return { tsv: toTSV(shown), html: toHTML(cells.map((row) => row.map((x) => ({ text: x.text, style: x.style }))), { doc: docId, sheet: activeId, range: s, cut, cells: cells.map((row) => row.map(({ input, style, note, value }) => ({ input, style, note, value }))), merges, at: clip.at }) };
  }
  keys.addEventListener("copy", (e) => { if (editing) return; e.preventDefault(); const p = copyPayload(false); if (p) { e.clipboardData.setData("text/plain", p.tsv); e.clipboardData.setData("text/html", p.html); } });
  keys.addEventListener("cut", (e) => { if (editing || readOnly) return; e.preventDefault(); const p = copyPayload(true); if (p) { e.clipboardData.setData("text/plain", p.tsv); e.clipboardData.setData("text/html", p.html); } });
  keys.addEventListener("paste", (e) => {
    if (editing || readOnly) return;
    e.preventDefault();
    const html = e.clipboardData.getData("text/html");
    const text = e.clipboardData.getData("text/plain");
    pasteFrom({ html, text });
  });
  function pasteFrom({ html, text }, mode = "all") {
    const payload = payloadFrom(html);
    if (payload && payload.cells) return pasteCells(payload, mode);
    let rows = html ? rowsFromHTML(html, (s) => new DOMParser().parseFromString(s, "text/html")) : null;
    if (!rows) {
      if (!text) return;
      rows = parseDelimited(text).map((row) => row.map((t) => ({ text: t })));
    }
    pasteCells({ cells: rows.map((row) => row.map((x) => ({ input: x && x.text !== "" ? x.text : undefined, style: x && x.style }))), external: true }, mode);
  }
  // mode: "all" | "values" | "formats" | "formulas"
  function pasteCells(payload, mode = "all") {
    const src = payload.cells;
    const h0 = src.length, w0 = Math.max(...src.map((r) => r.length), 1);
    const s = selRange();
    // A copied block pasted into a bigger selection that it fits evenly repeats, as in Excel
    const tileR = (s.r2 - s.r1 + 1) % h0 === 0 && s.r2 - s.r1 + 1 > h0 && !isWhole() ? (s.r2 - s.r1 + 1) / h0 : 1;
    const tileC = (s.c2 - s.c1 + 1) % w0 === 0 && s.c2 - s.c1 + 1 > w0 && !isWhole() ? (s.c2 - s.c1 + 1) / w0 : 1;
    const top = s.r1, left = s.c1;
    const changes = [];
    const fromKowari = !payload.external;
    const sameCut = fromKowari && payload.cut && clip && clip.at === payload.at && clip.cut;
    for (let tr = 0; tr < tileR; tr++) for (let tc = 0; tc < tileC; tc++) {
      for (let i = 0; i < h0; i++) for (let j = 0; j < w0; j++) {
        const x = (src[i] || [])[j] || {};
        const r = top + tr * h0 + i, c = left + tc * w0 + j;
        if (r >= MAX_ROWS || c >= MAX_COLS) continue;
        const ch = { r, c };
        if (mode !== "formats") {
          let input = mode === "values" ? x.value : x.input;
          if (input && input[0] === "=" && fromKowari && !sameCut && payload.range) input = "=" + moveFormula(input.slice(1), r - (payload.range.r1 + i), c - (payload.range.c1 + j));
          ch.input = input ?? "";
          if (mode === "all" && fromKowari) ch.note = x.note || "";
        }
        if (mode === "all" || mode === "formats") ch.style = x.style || null, ch.replaceStyle = true;
        if (mode === "values" && x.style && x.style.nf) ch.style = { nf: x.style.nf };
        changes.push(ch);
      }
    }
    ydoc.transact(() => {
      if (sameCut) {
        // Moving cells: clear the source, and formulas anywhere that pointed into it now point to the new place
        const from = clip.range;
        const fromSheet = wb.sheet(clip.sheet);
        const dr = top - from.r1, dc = left - from.c1;
        const fromName = fromSheet ? fromSheet.get("name") : null;
        const clears = [];
        eachCell(from, (r, c) => { if (r < top || r >= top + h0 || c < left || c >= left + w0 || clip.sheet !== activeId) clears.push({ r, c, input: "", style: null, note: "" }); });
        if (fromSheet) wb.setCells(clip.sheet, clears, LOCAL);
        if (fromName) wb.rewriteFormulas((f, sheet) => mapRefs(f, (ref) => {
          const target = ref.sheet || sheet.name;
          if (target !== fromName) return undefined;
          const [p, q] = [ref.parts[0], ref.parts[1] || ref.parts[0]];
          if (p.row === null || p.col === null || q.row === null || q.col === null) return undefined;
          if (Math.min(p.row, q.row) < from.r1 || Math.max(p.row, q.row) > from.r2 || Math.min(p.col, q.col) < from.c1 || Math.max(p.col, q.col) > from.c2) return undefined;
          const moved = moveFormula(ref.text.replace(/^.*!/, "").replace(/\$/g, ""), dr, dc);
          const destName = wb.sheet(activeId).get("name");
          return (ref.sheet || clip.sheet !== activeId ? quoteSheet(destName) + "!" : "") + moved;
        }));
        clip = null;
        grid.marquee = null;
      }
      wb.setCells(activeId, changes, LOCAL);
      if (mode === "all" && payload.merges && tileR === 1 && tileC === 1) for (const m of payload.merges) wb.merge(activeId, { r1: top + m.r1, c1: left + m.c1, r2: top + m.r2, c2: left + m.c2 }, LOCAL);
    }, LOCAL);
    grid.select({ r1: top, c1: left, r2: Math.min(MAX_ROWS - 1, top + h0 * tileR - 1), c2: Math.min(MAX_COLS - 1, left + w0 * tileC - 1), ar: top, ac: left });
  }
  async function pasteSpecial(mode) {
    // Values/formats from the last Kowari copy, or the system clipboard's text
    if (clip && clip.doc === docId) return pasteCells({ ...clip, cells: clip.cells.map((row) => row.map(({ input, style, note, value }) => ({ input, style, note, value }))), cut: false }, mode);
    try {
      const text = await navigator.clipboard.readText();
      pasteFrom({ text }, mode === "formats" ? "all" : mode);
    } catch { toast("Use Ctrl/⌘ + V to paste from other apps."); }
  }
  async function copyVia(cut) {
    const p = copyPayload(cut);
    if (!p) return;
    try {
      if (navigator.clipboard && window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([p.tsv], { type: "text/plain" }), "text/html": new Blob([p.html], { type: "text/html" }) })]);
      else await navigator.clipboard.writeText(p.tsv);
    } catch { /* the internal clipboard still works for pasting here */ }
  }

  // ---------- fill ----------
  function fillFrom(src, to) {
    if (readOnly) return;
    const changes = [];
    const vertical = to.dir === "down" || to.dir === "up";
    const back = to.dir === "up" || to.dir === "left";
    const count = vertical ? (to.dir === "down" ? to.r2 - src.r2 : src.r1 - to.r1) : to.dir === "right" ? to.c2 - src.c2 : src.c1 - to.c1;
    const lines = vertical ? [src.c1, src.c2] : [src.r1, src.r2];
    for (let line = lines[0]; line <= lines[1]; line++) {
      const cells = [];
      if (vertical) for (let r = src.r1; r <= src.r2; r++) cells.push({ r, c: line });
      else for (let c = src.c1; c <= src.c2; c++) cells.push({ r: line, c });
      const inputs = cells.map(({ r, c }) => wb.input(activeId, r, c) ?? "");
      const styles = cells.map(({ r, c }) => wb.style(activeId, r, c) || null);
      const n = cells.length;
      const out = continueSeries(inputs, count, {
        back,
        offset: (k) => {
          const i = (k - 1) % n;
          const srcCell = back ? cells[n - 1 - i] : cells[i];
          const dest = destOf(k);
          return [dest.r - srcCell.r, dest.c - srcCell.c];
        },
      });
      function destOf(k) {
        if (to.dir === "down") return { r: src.r2 + k, c: line };
        if (to.dir === "up") return { r: src.r1 - k, c: line };
        if (to.dir === "right") return { r: line, c: src.c2 + k };
        return { r: line, c: src.c1 - k };
      }
      out.forEach((input, idx) => {
        const k = idx + 1;
        const dest = destOf(k);
        const i = idx % n;
        changes.push({ ...dest, input, style: (back ? styles[n - 1 - i] : styles[i]) || null, replaceStyle: true });
      });
    }
    wb.setCells(activeId, changes, LOCAL);
    grid.select({ r1: to.r1, c1: to.c1, r2: to.r2, c2: to.c2, ar: grid.sel.ar, ac: grid.sel.ac });
  }
  function fillDirection(dir) {
    const s = selRange();
    if (dir === "down") {
      if (s.r1 === s.r2) { if (s.r1 === 0) return; fillFrom({ ...s, r1: s.r1 - 1, r2: s.r1 - 1 }, { ...s, r1: s.r1 - 1, dir: "down" }); return; }
      fillFromCopy({ ...s, r2: s.r1 }, s, "down");
    } else {
      if (s.c1 === s.c2) { if (s.c1 === 0) return; fillFrom({ ...s, c1: s.c1 - 1, c2: s.c1 - 1 }, { ...s, c1: s.c1 - 1, dir: "right" }); return; }
      fillFromCopy({ ...s, c2: s.c1 }, s, "right");
    }
  }
  // Ctrl+D / Ctrl+R copy the first row/column down/right (no series)
  function fillFromCopy(src, to, dir) {
    const changes = [];
    eachCell(to, (r, c) => {
      const sr = dir === "down" ? src.r1 : r, sc = dir === "right" ? src.c1 : c;
      if (r === sr && c === sc) return;
      const input = wb.input(activeId, sr, sc);
      changes.push({ r, c, input: input && input[0] === "=" ? "=" + moveFormula(input.slice(1), r - sr, c - sc) : input ?? "", style: wb.style(activeId, sr, sc) || null, replaceStyle: true });
    });
    wb.setCells(activeId, changes, LOCAL);
  }
  // Double-clicking the fill handle fills down as far as the column beside it has data
  function fillDownToData() {
    const s = selRange();
    const side = s.c1 > 0 && wb.input(activeId, s.r2 + 1, s.c1 - 1) !== undefined ? s.c1 - 1 : wb.input(activeId, s.r2 + 1, s.c2 + 1) !== undefined ? s.c2 + 1 : null;
    if (side === null) return;
    let r = s.r2 + 1;
    while (wb.input(activeId, r + 1, side) !== undefined) r++;
    fillFrom(s, { ...s, r2: r, dir: "down" });
  }

  // ---------- rows, columns and sizes ----------
  function resizeDims(axis, index, size) {
    const s = grid.sel;
    const indexes = (axis === "col" && s.whole === "col" && index >= s.c1 && index <= s.c2) ? range(s.c1, s.c2)
      : (axis === "row" && s.whole === "row" && index >= s.r1 && index <= s.r2) ? range(s.r1, s.r2) : [index];
    wb.setDim(activeId, axis, indexes, axis === "col" ? { w: Math.round(size), hidden: null } : { h: Math.round(size), hidden: null }, LOCAL);
  }
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  function autofit(axis, index) {
    const s = grid.sel;
    const indexes = axis === "col" && s.whole === "col" && index >= s.c1 && index <= s.c2 ? range(s.c1, s.c2) : axis === "row" && s.whole === "row" && index >= s.r1 && index <= s.r2 ? range(s.r1, s.r2) : [index];
    if (axis === "col") {
      for (const c of indexes) {
        let w = 40;
        const e = extentOf(activeId);
        for (let r = 0; r < Math.min(e.rows, 5000); r++) {
          const cell = cellView(activeId, r, c);
          if (!cell || !cell.text || grid.mergeAt(r, c)) continue;
          const lines = String(cell.text).split("\n");
          for (const line of lines) w = Math.max(w, grid.textWidth(line, grid.font(cell.style, 1)) + 14 + (cell.style && cell.style.indent ? cell.style.indent * 10 : 0));
        }
        wb.setDim(activeId, "col", [c], { w: Math.min(600, Math.ceil(w)), hidden: null }, LOCAL);
      }
    } else {
      for (const r of indexes) {
        let hgt = DEFAULT_ROW_HEIGHT;
        for (let c = 0; c < extentOf(activeId).cols; c++) {
          const cell = cellView(activeId, r, c);
          if (!cell || !cell.text) continue;
          const st = cell.style || {};
          const lineH = (st.fs || 11) * (4 / 3) * 1.25;
          const lines = st.wrap ? grid.wrapLines(cell.text, grid.font(st, 1), wb.colWidth(activeId, c) - 8).length : String(cell.text).split("\n").length;
          hgt = Math.max(hgt, Math.ceil(lines * lineH + 8));
        }
        wb.setDim(activeId, "row", [r], { h: hgt === DEFAULT_ROW_HEIGHT ? null : hgt, hidden: null }, LOCAL);
      }
    }
  }
  function insertDims(axis, where) {
    const s = selRange();
    const count = axis === "row" ? s.r2 - s.r1 + 1 : s.c2 - s.c1 + 1;
    const at = axis === "row" ? (where === "after" ? s.r2 + 1 : s.r1) : where === "after" ? s.c2 + 1 : s.c1;
    if (count > 1000 && !isWhole()) { toast("Select up to 1,000 rows or columns to insert."); return; }
    wb.insert(activeId, axis, at, Math.min(count, 1000), LOCAL);
  }
  function deleteDims(axis) {
    const s = selRange();
    const at = axis === "row" ? s.r1 : s.c1;
    const count = axis === "row" ? s.r2 - s.r1 + 1 : s.c2 - s.c1 + 1;
    wb.remove(activeId, axis, at, Math.min(count, axis === "row" ? MAX_ROWS : MAX_COLS), LOCAL);
    grid.select({ r1: s.r1, c1: s.c1, r2: s.r1, c2: s.c1 });
  }
  function hideDims(axis, hidden) {
    const s = selRange();
    const indexes = axis === "row" ? range(s.r1, s.r2) : range(s.c1, s.c2);
    if (hidden) wb.setDim(activeId, axis, indexes, { hidden: true }, LOCAL);
    else {
      // Unhide: the hidden ones inside the selection, or the ones just before it when it's one row/column
      const before = axis === "row" ? s.r1 - 1 : s.c1 - 1;
      const extra = [];
      for (let i = before; i >= 0 && (axis === "row" ? wb.rowInfo(activeId, i) : wb.colInfo(activeId, i))?.hidden; i--) extra.push(i);
      wb.setDim(activeId, axis, [...indexes, ...extra], { hidden: null }, LOCAL);
    }
  }

  // ---------- sort and filter ----------
  // Does the range's first row look like headings? (text over a column with numbers or more varied content)
  function hasHeader(rg) {
    if (rg.r2 <= rg.r1) return false;
    let text = 0, below = 0;
    for (let c = rg.c1; c <= rg.c2; c++) {
      const v = calc.value(activeId, rg.r1, c);
      const w = calc.value(activeId, rg.r1 + 1, c);
      if (typeof v === "string") text++;
      if (typeof w === "number" || (wb.style(activeId, rg.r1, c) || {}).b) below++;
    }
    return text === rg.c2 - rg.c1 + 1 && (below > 0 || rg.c2 === rg.c1 ? true : true);
  }
  function sortRange(dir, { range: given, col, header } = {}) {
    if (readOnly) return;
    let rg = given || (grid.sel.r1 === grid.sel.r2 && grid.sel.c1 === grid.sel.c2 ? currentRegion(grid.sel.ar, grid.sel.ac) : usedSel());
    if (!rg) return;
    const head = header !== undefined ? header : hasHeader(rg);
    const from = rg.r1 + (head ? 1 : 0);
    if (from >= rg.r2) return;
    if (wb.merges(activeId).some((m) => !(m.r2 < from || m.r1 > rg.r2 || m.c2 < rg.c1 || m.c1 > rg.c2))) { toast("Unmerge the cells first: merged cells can't be sorted."); return; }
    const by = col ?? grid.sel.ac;
    const rows = [];
    for (let r = from; r <= rg.r2; r++) rows.push(r);
    const keyOf = (r) => calc.value(activeId, r, by);
    const order = rows.slice().sort((a, b) => {
      const x = keyOf(a), y = keyOf(b);
      const blank = (v) => v === null || v === "";
      if (blank(x) !== blank(y)) return blank(x) ? 1 : -1; // empties last either way
      return dir * compareValues(x, y) || a - b;
    });
    const changes = [];
    order.forEach((srcRow, i) => {
      const dest = from + i;
      if (srcRow === dest) return;
      for (let c = rg.c1; c <= rg.c2; c++) {
        const input = wb.input(activeId, srcRow, c);
        changes.push({ r: dest, c, input: input && input[0] === "=" ? "=" + moveFormula(input.slice(1), dest - srcRow, 0) : input ?? "", style: wb.style(activeId, srcRow, c) || null, replaceStyle: true, note: wb.note(activeId, srcRow, c) || "" });
      }
    });
    wb.setCells(activeId, changes, LOCAL);
  }
  function toggleFilter() {
    if (readOnly) return;
    if (wb.filter(activeId)) { wb.setFilter(activeId, null, LOCAL); return; }
    const rg = grid.sel.r1 === grid.sel.r2 && grid.sel.c1 === grid.sel.c2 ? currentRegion(grid.sel.ar, grid.sel.ac) : usedSel();
    if (!rg) { toast("Select a table of data to filter."); return; }
    wb.setFilter(activeId, { range: formatRange(rg), hide: {} }, LOCAL);
  }
  function filterMenu(c, at) {
    const f = wb.filter(activeId);
    if (!f) return;
    const rg = parseRange(f.range);
    const last = Math.min(rg.r2, extentOf(activeId).rows - 1);
    const counts = new Map();
    for (let r = rg.r1 + 1; r <= last; r++) {
      const text = display(calc.value(activeId, r, c), (wb.style(activeId, r, c) || {}).nf).text;
      counts.set(text, (counts.get(text) || 0) + 1);
    }
    const values = [...counts.keys()].sort((a, b) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })));
    const hidden = new Set((f.hide || {})[c] || []);
    const search = h("input", { class: "sx-input", placeholder: "Search", "aria-label": "Search values" });
    const list = h("div", { class: "sx-filter-list" });
    const boxes = [];
    const render = () => {
      const q = search.value.trim().toLowerCase();
      list.replaceChildren(...values.filter((v) => !q || v.toLowerCase().includes(q)).map((v) => {
        const box = h("input", { type: "checkbox" });
        box.checked = !hidden.has(v);
        box.addEventListener("change", () => { if (box.checked) hidden.delete(v); else hidden.add(v); });
        boxes.push(box);
        return h("label", { class: "sx-filter-item" }, [box, h("span", { text: v === "" ? "(Empty)" : v }), h("span", { class: "sx-muted", text: String(counts.get(v)) })]);
      }));
    };
    render();
    search.addEventListener("input", render);
    const apply = () => {
      const hide = { ...(f.hide || {}) };
      if (hidden.size) hide[c] = [...hidden]; else delete hide[c];
      wb.setFilter(activeId, { ...f, hide }, LOCAL);
      closeMenus();
    };
    const pop = popover({ left: at.hostRect.left + at.left, top: at.hostRect.top + at.top }, [
      h("div", { class: "sx-pop-title", text: `Filter ${colName(c)}` }),
      h("div", { class: "sx-row" }, [
        h("button", { type: "button", class: "sx-btn", onclick: () => { sortRange(1, { range: { ...rg, r2: last }, col: c, header: true }); closeMenus(); } }, [icon("sortAsc"), "A → Z"]),
        h("button", { type: "button", class: "sx-btn", onclick: () => { sortRange(-1, { range: { ...rg, r2: last }, col: c, header: true }); closeMenus(); } }, [icon("sortDesc"), "Z → A"]),
      ]),
      search,
      h("div", { class: "sx-row" }, [
        h("button", { type: "button", class: "sx-link", text: "Select all", onclick: () => { hidden.clear(); render(); } }),
        h("button", { type: "button", class: "sx-link", text: "Clear", onclick: () => { values.forEach((v) => hidden.add(v)); render(); } }),
      ]),
      list,
      h("div", { class: "sx-row sx-end" }, [
        h("button", { type: "button", class: "sx-btn", text: "Cancel", onclick: closeMenus }),
        h("button", { type: "button", class: "sx-btn sx-primary", text: "Apply", onclick: apply }),
      ]),
    ]);
    search.focus();
    return pop;
  }
  function listMenu(r, c, rect) {
    const cell = cellView(activeId, r, c);
    if (!cell || !cell.list || readOnly) return;
    const host = gridHost.getBoundingClientRect();
    menu({ left: host.left + rect.x, top: host.top + rect.y + rect.h, width: rect.w }, cell.list.map((item) => ({
      label: String(item), checked: String(item).toLowerCase() === String(cell.text).toLowerCase(),
      run: () => wb.setCells(activeId, [{ r, c, input: String(item) }], LOCAL),
    })));
  }

  // ---------- merges, borders, notes, links ----------
  function mergeCells(kind) {
    const s = selRange();
    if (kind === "unmerge") { wb.unmerge(activeId, s, LOCAL); return; }
    if (s.r1 === s.r2 && s.c1 === s.c2) return;
    const lost = filledIn(s).filter(({ r, c }) => r !== s.r1 || c !== s.c1).length;
    const go = () => {
      ydoc.transact(() => {
        if (kind === "across") for (let r = s.r1; r <= s.r2; r++) wb.merge(activeId, { r1: r, c1: s.c1, r2: r, c2: s.c2 }, LOCAL);
        else if (kind === "down") for (let c = s.c1; c <= s.c2; c++) wb.merge(activeId, { r1: s.r1, c1: c, r2: s.r2, c2: c }, LOCAL);
        else wb.merge(activeId, s, LOCAL);
        if (kind === "center") applyStyle({ ha: "center", va: "middle" });
      }, LOCAL);
    };
    if (lost && kind !== "across" && kind !== "down") confirmBox(`Merging keeps only the top-left value; ${lost} other cell${lost === 1 ? "" : "s"} will be cleared. You can undo this.`, "Merge", go);
    else go();
  }
  function applyBorders(kind, colorValue = borderColor, weight = borderWeight) {
    const s = isWhole() ? usedSel() : selRange();
    const spec = `${weight} ${colorValue}`;
    const changes = [];
    eachCell(s, (r, c) => {
      const bd = { ...((wb.style(activeId, r, c) || {}).bd || {}) };
      const top = r === s.r1, bottom = r === s.r2, left = c === s.c1, right = c === s.c2;
      const set = (side, on) => { if (on) bd[side] = spec; };
      switch (kind) {
        case "all": set("t", true); set("b", true); set("l", true); set("r", true); break;
        case "outer": set("t", top); set("b", bottom); set("l", left); set("r", right); break;
        case "inner": set("b", !bottom); set("r", !right); break;
        case "top": set("t", top); break;
        case "bottom": set("b", bottom); break;
        case "left": set("l", left); break;
        case "right": set("r", right); break;
        case "none": delete bd.t; delete bd.b; delete bd.l; delete bd.r; break;
      }
      changes.push({ r, c, style: { bd: Object.keys(bd).length ? bd : null } });
    });
    // Clearing also clears the neighbours' edges that touch the selection
    if (kind === "none") {
      for (let c = s.c1; c <= s.c2; c++) { strip(s.r1 - 1, c, "b"); strip(s.r2 + 1, c, "t"); }
      for (let r = s.r1; r <= s.r2; r++) { strip(r, s.c1 - 1, "r"); strip(r, s.c2 + 1, "l"); }
    }
    function strip(r, c, side) {
      if (r < 0 || c < 0) return;
      const bd = (wb.style(activeId, r, c) || {}).bd;
      if (!bd || !bd[side]) return;
      const next = { ...bd };
      delete next[side];
      changes.push({ r, c, style: { bd: Object.keys(next).length ? next : null } });
    }
    wb.setCells(activeId, changes, LOCAL);
  }
  let borderColor = "#202020";
  let borderWeight = "thin";
  function editNote() {
    if (readOnly) return;
    const { ar: r, ac: c } = grid.sel;
    const rect = grid.cellRect(r, c);
    const host = gridHost.getBoundingClientRect();
    const area = h("textarea", { class: "sx-input sx-note-input", rows: 4, maxlength: "2000", "aria-label": `Note for ${a1(r, c)}` });
    area.value = wb.note(activeId, r, c) || "";
    const save = () => { wb.setCells(activeId, [{ r, c, note: area.value.trim() }], LOCAL); closeMenus(); focusGrid(); };
    area.addEventListener("keydown", (e) => { if (e.key === "Enter" && mod(e)) { e.preventDefault(); save(); } if (e.key === "Escape") { closeMenus(); focusGrid(); } e.stopPropagation(); });
    popover({ left: host.left + rect.x + rect.w + 4, top: host.top + rect.y }, [
      h("div", { class: "sx-pop-title", text: `Note on ${a1(r, c)}` }), area,
      h("div", { class: "sx-row sx-end" }, [
        area.value ? h("button", { type: "button", class: "sx-btn", text: "Delete", onclick: () => { area.value = ""; save(); } }) : null,
        h("button", { type: "button", class: "sx-btn sx-primary", text: "Save", onclick: save }),
      ]),
    ]);
    area.focus();
  }
  function insertLink() {
    if (readOnly) return;
    const { ar: r, ac: c } = grid.sel;
    const current = wb.input(activeId, r, c) || "";
    const m = /^=HYPERLINK\("([^"]*)"(?:,\s*"([^"]*)")?\)$/i.exec(current);
    const url = h("input", { class: "sx-input", type: "url", placeholder: "https://…", value: m ? m[1] : "", "aria-label": "Link" });
    const label = h("input", { class: "sx-input", placeholder: "Text to show", value: m ? m[2] || "" : current[0] === "=" ? "" : current, "aria-label": "Text" });
    const rect = grid.cellRect(r, c);
    const host = gridHost.getBoundingClientRect();
    const save = () => {
      const u = url.value.trim();
      if (u && !/^https?:\/\//i.test(u)) { toast("Links must start with http:// or https://"); return; }
      const t = label.value.trim().replace(/"/g, "''");
      wb.setCells(activeId, [{ r, c, input: u ? `=HYPERLINK("${u.replace(/"/g, "%22")}"${t ? `,"${t}"` : ""})` : label.value }], LOCAL);
      closeMenus();
      focusGrid();
    };
    for (const i of [url, label]) i.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); e.stopPropagation(); });
    popover({ left: host.left + rect.x, top: host.top + rect.y + rect.h + 4 }, [h("div", { class: "sx-pop-title", text: "Link" }), url, label, h("div", { class: "sx-row sx-end" }, [h("button", { type: "button", class: "sx-btn sx-primary", text: "Save", onclick: save })])]);
    url.focus();
  }
  // Hover: notes, and links in =HYPERLINK cells
  let tipTimer = null;
  function hover(hit) {
    clearTimeout(tipTimer);
    if (!hit || hit.area !== "cell") { hideTip(); return; }
    const note = wb.note(activeId, hit.r, hit.c);
    const input = wb.input(activeId, hit.r, hit.c);
    const link = input && /^=HYPERLINK\("(https?:\/\/[^"]+)"/i.exec(input);
    const cell = cellView(activeId, hit.r, hit.c);
    const err = cell && cell.error ? calc.value(activeId, hit.r, hit.c) : null;
    if (!note && !link && !(err && err.message)) { hideTip(); return; }
    tipTimer = setTimeout(() => {
      const rect = grid.cellRect(hit.r, hit.c);
      tip.replaceChildren(
        note ? h("div", { class: "sx-tip-note", text: note }) : null,
        link ? h("a", { href: link[1], target: "_blank", rel: "noopener noreferrer", text: link[1] }) : null,
        err && err.message ? h("div", { class: "sx-tip-error" }, [h("b", { text: err.error }), " ", err.message]) : null,
      );
      Object.assign(tip.style, { left: `${Math.min(rect.x + rect.w + 4, grid.w - 260)}px`, top: `${rect.y}px` });
      tip.hidden = false;
    }, 250);
  }
  function hideTip() { clearTimeout(tipTimer); tip.hidden = true; }
  tip.addEventListener("pointerenter", () => clearTimeout(tipTimer));

  // ---------- freeze ----------
  function freeze(kind) {
    const s = grid.sel;
    const fr = wb.freeze(activeId);
    if (kind === "none") wb.setFreeze(activeId, 0, 0, LOCAL);
    else if (kind === "row") wb.setFreeze(activeId, fr.rows === 1 ? 0 : 1, fr.cols, LOCAL);
    else if (kind === "col") wb.setFreeze(activeId, fr.rows, fr.cols === 1 ? 0 : 1, LOCAL);
    else wb.setFreeze(activeId, s.ar, s.ac, LOCAL);
  }

  // ---------- find and replace ----------
  let findState = null;
  function openFind(replace) {
    const q = h("input", { class: "sx-input", placeholder: "Find", "aria-label": "Find" });
    const r = h("input", { class: "sx-input", placeholder: "Replace with", "aria-label": "Replace with" });
    const caseBox = h("input", { type: "checkbox" });
    const wholeBox = h("input", { type: "checkbox" });
    const formulasBox = h("input", { type: "checkbox" });
    const allSheets = h("input", { type: "checkbox" });
    const count = h("div", { class: "sx-muted sx-find-count", "aria-live": "polite" });
    findState = { matches: [], index: -1, stale: true };
    const search = () => {
      const text = q.value;
      findState.matches = [];
      findState.index = -1;
      findState.stale = false;
      if (!text) { count.textContent = ""; return; }
      const needle = caseBox.checked ? text : text.toLowerCase();
      const sheets = allSheets.checked ? wb.sheets() : [{ id: activeId }];
      for (const s of sheets) {
        const entries = wb.entries(s.id).sort((a, b) => a.r - b.r || a.c - b.c);
        for (const { r, c, input } of entries) {
          const hay = formulasBox.checked || input[0] !== "=" ? input : cellView(s.id, r, c)?.text ?? display(calc.value(s.id, r, c)).text;
          const x = caseBox.checked ? String(hay) : String(hay).toLowerCase();
          if (wholeBox.checked ? x === needle : x.includes(needle)) findState.matches.push({ sheet: s.id, r, c });
        }
      }
      count.textContent = findState.matches.length ? `${findState.matches.length} found` : "No matches";
    };
    const go = (dir) => {
      if (findState.stale) search();
      const m = findState.matches;
      if (!m.length) return;
      const s = grid.sel;
      if (findState.index === -1) {
        const after = m.findIndex((x) => (x.sheet === activeId && (x.r > s.ar || (x.r === s.ar && x.c > s.ac))));
        findState.index = dir > 0 ? (after === -1 ? 0 : after) : (after <= 0 ? m.length - 1 : after - 1);
      } else findState.index = (findState.index + dir + m.length) % m.length;
      const hit = m[findState.index];
      if (hit.sheet !== activeId) setActive(hit.sheet);
      grid.select({ r1: hit.r, c1: hit.c, r2: hit.r, c2: hit.c });
      count.textContent = `${findState.index + 1} of ${m.length}`;
    };
    const replaceIn = (input) => {
      const flags = caseBox.checked ? "g" : "gi";
      if (wholeBox.checked) return r.value;
      return input.replace(new RegExp(q.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), flags), r.value.replace(/\$/g, "$$$$"));
    };
    const replaceOne = () => {
      if (readOnly) return;
      if (findState.stale) search();
      const hit = findState.matches[findState.index];
      if (!hit) { go(1); return; }
      const input = wb.input(hit.sheet, hit.r, hit.c);
      if (input === undefined || (input[0] === "=" && !formulasBox.checked)) { go(1); return; }
      wb.setCells(hit.sheet, [{ r: hit.r, c: hit.c, input: replaceIn(input) }], LOCAL);
      search();
      go(1);
    };
    const replaceAll = () => {
      if (readOnly) return;
      search();
      const bySheet = new Map();
      for (const m of findState.matches) {
        const input = wb.input(m.sheet, m.r, m.c);
        if (input === undefined || (input[0] === "=" && !formulasBox.checked)) continue;
        if (!bySheet.has(m.sheet)) bySheet.set(m.sheet, []);
        bySheet.get(m.sheet).push({ r: m.r, c: m.c, input: replaceIn(input) });
      }
      let n = 0;
      ydoc.transact(() => { for (const [id, changes] of bySheet) { wb.setCells(id, changes, LOCAL); n += changes.length; } }, LOCAL);
      count.textContent = `Replaced ${n}`;
      findState.stale = true;
    };
    q.addEventListener("input", () => { findState.stale = true; search(); });
    for (const box of [caseBox, wholeBox, formulasBox, allSheets]) box.addEventListener("change", () => { findState.stale = true; search(); });
    q.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go(e.shiftKey ? -1 : 1); } if (e.key === "Escape") closeSide("find"); });
    r.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); replaceOne(); } if (e.key === "Escape") closeSide("find"); });
    openSide("find", replace ? "Find and replace" : "Find", [
      q,
      replace && !readOnly ? r : null,
      h("label", { class: "sx-check" }, [caseBox, "Match case"]),
      h("label", { class: "sx-check" }, [wholeBox, "Match the whole cell"]),
      h("label", { class: "sx-check" }, [formulasBox, "Search inside formulas"]),
      h("label", { class: "sx-check" }, [allSheets, "All sheets"]),
      count,
      h("div", { class: "sx-row" }, [
        h("button", { type: "button", class: "sx-btn", text: "Previous", onclick: () => go(-1) }),
        h("button", { type: "button", class: "sx-btn sx-primary", text: "Next", onclick: () => go(1) }),
      ]),
      replace && !readOnly ? h("div", { class: "sx-row" }, [
        h("button", { type: "button", class: "sx-btn", text: "Replace", onclick: replaceOne }),
        h("button", { type: "button", class: "sx-btn", text: "Replace all", onclick: replaceAll }),
      ]) : null,
    ]);
    q.focus();
  }

  // ---------- conditional formatting and validation ----------
  const PRESETS = [
    { label: "Light red", style: { bg: "#fde7e7", fc: "#a52020" } },
    { label: "Yellow", style: { bg: "#fff1d6", fc: "#8a5a00" } },
    { label: "Green", style: { bg: "#e3f6e3", fc: "#106b10" } },
    { label: "Blue", style: { bg: "#e3eefc", fc: "#184f95" } },
    { label: "Bold red text", style: { fc: "#d93025", b: true } },
  ];
  function openRules() {
    const list = h("div", { class: "sx-rule-list" });
    const drawList = () => {
      const rules = wb.items(activeId, "rules");
      list.replaceChildren(...(rules.length ? rules.map((rule) => {
        const t = RULE_TYPES.find((x) => x.id === rule.type);
        const swatch = h("span", { class: "sx-rule-swatch", style: rule.type === "scale" || rule.type === "bar" ? { background: `linear-gradient(90deg, #fff, ${rule.color || "#2a78d6"})` } : { background: (rule.style && rule.style.bg) || "transparent", color: (rule.style && rule.style.fc) || "inherit" }, text: "Aa" });
        return h("div", { class: "sx-rule" }, [
          swatch,
          h("div", { class: "sx-rule-text" }, [h("b", { text: `${t ? t.label : rule.type}${rule.value !== undefined && rule.value !== "" && t && t.inputs ? " " + rule.value + (rule.value2 !== undefined && t.inputs > 1 ? " and " + rule.value2 : "") : ""}` }), h("span", { class: "sx-muted", text: rule.range })]),
          readOnly ? null : h("button", { type: "button", class: "sx-icon", "aria-label": "Delete rule", onclick: () => { wb.deleteItem(activeId, "rules", rule.id, LOCAL); drawList(); } }, [icon("trash")]),
        ]);
      }) : [h("p", { class: "sx-muted", text: "No rules on this sheet yet." })]));
    };
    drawList();
    if (readOnly) { openSide("rules", "Conditional formatting", [list]); return; }
    const rangeIn = h("input", { class: "sx-input", value: formatRange(isWhole() ? usedSel() : selRange()), "aria-label": "Apply to range" });
    const type = h("select", { class: "sx-input", "aria-label": "Rule" }, RULE_TYPES.map((t) => h("option", { value: t.id, text: t.label })));
    const v1 = h("input", { class: "sx-input", placeholder: "Value", "aria-label": "Value" });
    const v2 = h("input", { class: "sx-input", placeholder: "and", "aria-label": "Second value" });
    let preset = 0;
    let scaleColor = "#2a78d6";
    const presets = h("div", { class: "sx-presets" });
    const drawPresets = () => {
      const t = type.value;
      if (t === "scale" || t === "bar") {
        presets.replaceChildren(...["#2a78d6", "#1baf7a", "#eb6834", "#e34948", "#6250d6"].map((c) => h("button", { type: "button", class: "sx-preset" + (c === scaleColor ? " on" : ""), style: { background: `linear-gradient(90deg, #fff, ${c})` }, "aria-label": c, onclick: () => { scaleColor = c; drawPresets(); } })));
      } else {
        presets.replaceChildren(...PRESETS.map((p, i) => h("button", { type: "button", class: "sx-preset" + (i === preset ? " on" : ""), style: { background: p.style.bg || "transparent", color: p.style.fc, fontWeight: p.style.b ? "700" : "" }, text: "Aa", title: p.label, "aria-label": p.label, onclick: () => { preset = i; drawPresets(); } })));
      }
    };
    const sync = () => {
      const t = RULE_TYPES.find((x) => x.id === type.value);
      v1.hidden = !t.inputs;
      v2.hidden = t.inputs < 2;
      v1.placeholder = type.value === "formula" ? "e.g. =B2>C2 (for the first cell)" : type.value === "top" || type.value === "bottom" ? "How many (e.g. 10)" : "Value";
      drawPresets();
    };
    type.addEventListener("change", sync);
    sync();
    const add = () => {
      const rg = parseRange(rangeIn.value.trim());
      if (!rg) { toast("Give a range like B2:B50."); return; }
      const t = type.value;
      const rule = { type: t, range: formatRange({ ...rg, sheet: undefined }) };
      const meta = RULE_TYPES.find((x) => x.id === t);
      if (meta.inputs) { if (!v1.value.trim()) { toast("Fill in the value."); return; } rule.value = v1.value.trim(); }
      if (meta.inputs > 1) { if (!v2.value.trim()) { toast("Fill in both values."); return; } rule.value2 = v2.value.trim(); }
      if (t === "scale" || t === "bar") rule.color = scaleColor; else rule.style = PRESETS[preset].style;
      wb.putItem(activeId, "rules", rule, LOCAL);
      v1.value = ""; v2.value = "";
      drawList();
    };
    openSide("rules", "Conditional formatting", [
      list, h("div", { class: "sx-side-sep" }), h("div", { class: "sx-label", text: "New rule" }),
      h("label", { class: "sx-field" }, [h("span", { text: "Range" }), rangeIn]),
      h("label", { class: "sx-field" }, [h("span", { text: "Format cells if" }), type]),
      v1, v2, h("div", { class: "sx-label", text: "Look" }), presets,
      h("button", { type: "button", class: "sx-btn sx-primary", text: "Add rule", onclick: add }),
    ]);
  }
  function openValidation() {
    const list = h("div", { class: "sx-rule-list" });
    const drawList = () => {
      const items = wb.items(activeId, "validation");
      list.replaceChildren(...(items.length ? items.map((v) => h("div", { class: "sx-rule" }, [
        h("div", { class: "sx-rule-text" }, [h("b", { text: Array.isArray(v.list) ? v.list.join(", ") : `From ${v.source}` }), h("span", { class: "sx-muted", text: v.range })]),
        readOnly ? null : h("button", { type: "button", class: "sx-icon", "aria-label": "Delete", onclick: () => { wb.deleteItem(activeId, "validation", v.id, LOCAL); drawList(); } }, [icon("trash")]),
      ])) : [h("p", { class: "sx-muted", text: "No dropdown lists on this sheet yet." })]));
    };
    drawList();
    if (readOnly) { openSide("validation", "Dropdown lists", [list]); return; }
    const rangeIn = h("input", { class: "sx-input", value: formatRange(isWhole() ? usedSel() : selRange()), "aria-label": "Cells" });
    const itemsIn = h("textarea", { class: "sx-input", rows: 4, placeholder: "One choice per line, or a range like H2:H10", "aria-label": "Choices" });
    const add = () => {
      const rg = parseRange(rangeIn.value.trim());
      if (!rg) { toast("Give the cells as a range like D2:D200."); return; }
      const raw = itemsIn.value.trim();
      if (!raw) { toast("Add the choices."); return; }
      const source = parseRange(raw);
      const item = { range: formatRange({ ...rg, sheet: undefined }) };
      if (source && !raw.includes("\n")) item.source = raw;
      else item.list = raw.split(/\n|,/).map((x) => x.trim()).filter(Boolean).slice(0, 500);
      wb.putItem(activeId, "validation", item, LOCAL);
      itemsIn.value = "";
      drawList();
    };
    openSide("validation", "Dropdown lists", [
      list, h("div", { class: "sx-side-sep" }), h("div", { class: "sx-label", text: "New list" }),
      h("label", { class: "sx-field" }, [h("span", { text: "Cells" }), rangeIn]),
      h("label", { class: "sx-field" }, [h("span", { text: "Choices" }), itemsIn]),
      h("p", { class: "sx-muted sx-small", text: "The cells get a dropdown (Alt + ↓ opens it). Anything else typed is marked with a red corner." }),
      h("button", { type: "button", class: "sx-btn sx-primary", text: "Add list", onclick: add }),
    ]);
  }

  // ---------- side panel ----------
  let sideKind = null;
  function openSide(kind, title, content) {
    sideKind = kind;
    side.hidden = false;
    side.replaceChildren(
      h("div", { class: "sx-side-head" }, [h("b", { text: title }), h("button", { type: "button", class: "sx-icon", "aria-label": "Close", onclick: () => closeSide() }, [icon("x")])]),
      h("div", { class: "sx-side-body" }, content),
    );
    grid.resize();
  }
  function closeSide(kind) {
    if (kind && sideKind !== kind) return;
    if (sideKind === "chart" && charts) charts.deselect();
    sideKind = null;
    side.hidden = true;
    side.replaceChildren();
    grid.resize();
    if (findState) findState = null;
  }

  // ---------- menus ----------
  function closeMenus() { element.querySelectorAll(".sx-menu, .sx-pop").forEach((m) => m.remove()); document.removeEventListener("pointerdown", outside, true); }
  function outside(e) { if (!e.target.closest(".sx-menu, .sx-pop")) closeMenus(); }
  function place(el, at) {
    element.append(el);
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    let left = at.left, top = at.top;
    if (left + r.width > vw - 8) left = Math.max(8, vw - r.width - 8);
    if (top + r.height > vh - 8) top = Math.max(8, (at.flipTop ?? at.top) - r.height);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    setTimeout(() => document.addEventListener("pointerdown", outside, true), 0);
  }
  // items: [{ label, run, disabled, checked, danger, keys, sub, icon }] or "-"
  function menu(anchor, items, { keepOthers = false } = {}) {
    if (!keepOthers) closeMenus();
    const at = anchor instanceof Element ? (() => { const r = anchor.getBoundingClientRect(); return { left: r.left, top: r.bottom + 4, flipTop: r.top - 4 }; })() : anchor;
    const list = h("div", { class: "sx-menu", role: "menu" });
    const buttons = [];
    for (const it of items) {
      if (it === "-") { list.append(h("div", { class: "sx-menu-sep", role: "separator" })); continue; }
      const b = h("button", { type: "button", role: "menuitem", class: "sx-menu-item" + (it.danger ? " danger" : ""), disabled: it.disabled || null }, [
        h("span", { class: "sx-menu-check" }, [it.checked ? icon("check", 14) : it.icon ? icon(it.icon, 14) : ""]),
        h("span", { class: "sx-menu-label", text: it.label }),
        it.keys ? h("span", { class: "sx-menu-keys", text: it.keys }) : it.sub ? icon("chevron", 14) : null,
      ]);
      b.addEventListener("click", (e) => {
        if (it.sub) {
          const r = b.getBoundingClientRect();
          element.querySelectorAll(".sx-pop.sub").forEach((m) => m.remove());
          const pop = h("div", { class: "sx-pop sub" }, [].concat(it.sub()));
          place(pop, { left: r.right + 4, top: r.top, flipTop: r.bottom });
          e.stopPropagation();
          return;
        }
        closeMenus();
        it.run && it.run();
        if (!editing && !element.querySelector(".sx-pop") && sideKind === null) focusGrid();
      });
      buttons.push(b);
      list.append(b);
    }
    list.addEventListener("keydown", (e) => {
      const i = buttons.indexOf(document.activeElement);
      if (e.key === "ArrowDown") { e.preventDefault(); (buttons.slice(i + 1).find((b) => !b.disabled) || buttons.find((b) => !b.disabled)).focus(); }
      if (e.key === "ArrowUp") { e.preventDefault(); (buttons.slice(0, Math.max(0, i)).reverse().find((b) => !b.disabled) || buttons.slice().reverse().find((b) => !b.disabled)).focus(); }
      if (e.key === "Escape") { closeMenus(); focusGrid(); }
    });
    if (at.width) list.style.minWidth = `${at.width}px`;
    place(list, at);
    const first = buttons.find((b) => !b.disabled);
    if (first) first.focus({ preventScroll: true });
    return list;
  }
  function popover(at, content) {
    closeMenus();
    const pop = h("div", { class: "sx-pop", role: "dialog" }, content);
    pop.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeMenus(); focusGrid(); } e.stopPropagation(); });
    place(pop, at);
    return pop;
  }
  function colorGrid(pick, allowNone = true) {
    const custom = h("input", { type: "color", class: "sx-color-input", "aria-label": "Custom colour" });
    custom.addEventListener("change", () => { pick(custom.value); closeMenus(); });
    return h("div", { class: "sx-colors" }, [
      allowNone ? h("button", { type: "button", class: "sx-color-none", text: "None", onclick: () => { pick(null); closeMenus(); } }) : null,
      h("div", { class: "sx-color-grid" }, PALETTE.map((c) => h("button", { type: "button", class: "sx-color", style: { background: c }, title: c, "aria-label": c, onclick: () => { pick(c); closeMenus(); } }))),
      h("label", { class: "sx-color-custom" }, [custom, "Custom…"]),
    ]);
  }
  function confirmBox(text, action, run) {
    const at = (() => { const r = gridHost.getBoundingClientRect(); return { left: r.left + r.width / 2 - 160, top: r.top + 60 }; })();
    popover(at, [
      h("p", { class: "sx-confirm", text }),
      h("div", { class: "sx-row sx-end" }, [
        h("button", { type: "button", class: "sx-btn", text: "Cancel", onclick: () => { closeMenus(); focusGrid(); } }),
        h("button", { type: "button", class: "sx-btn sx-danger", text: action, onclick: () => { closeMenus(); run(); focusGrid(); } }),
      ]),
    ]).querySelector(".sx-danger").focus();
  }

  function cellMenu(e) {
    const s = selRange();
    const rows = s.r2 - s.r1 + 1, cols = s.c2 - s.c1 + 1;
    const plural = (n, w) => `${n === 1 ? "" : n + " "}${w}${n === 1 ? "" : "s"}`;
    const at = { left: e.x, top: e.y, flipTop: e.y };
    const ro = readOnly;
    const ctrl = isMac ? "⌘" : "Ctrl+";
    const items = [
      { label: "Cut", icon: "cut", keys: `${ctrl}X`, disabled: ro, run: () => copyVia(true) },
      { label: "Copy", icon: "copy", keys: `${ctrl}C`, run: () => copyVia(false) },
      { label: "Paste", icon: "paste", keys: `${ctrl}V`, disabled: ro, run: () => pasteSpecial("all") },
      { label: "Paste special", disabled: ro, sub: () => [
        h("button", { type: "button", class: "sx-menu-item", text: "Values only", onclick: () => { closeMenus(); pasteSpecial("values"); } }),
        h("button", { type: "button", class: "sx-menu-item", text: "Formatting only", onclick: () => { closeMenus(); pasteSpecial("formats"); } }),
      ] },
      "-",
    ];
    if (e.area !== "col") items.push(
      { label: `Insert ${plural(rows, "row")} above`, icon: "rowAbove", disabled: ro, run: () => insertDims("row", "before") },
      { label: `Insert ${plural(rows, "row")} below`, disabled: ro, run: () => insertDims("row", "after") },
    );
    if (e.area !== "row") items.push(
      { label: `Insert ${plural(cols, "column")} left`, icon: "colLeft", disabled: ro, run: () => insertDims("col", "before") },
      { label: `Insert ${plural(cols, "column")} right`, disabled: ro, run: () => insertDims("col", "after") },
    );
    if (e.area !== "col") items.push({ label: `Delete ${plural(rows, "row")}`, disabled: ro, run: () => deleteDims("row") });
    if (e.area !== "row") items.push({ label: `Delete ${plural(cols, "column")}`, disabled: ro, run: () => deleteDims("col") });
    if (e.area === "row") items.push("-", { label: `Hide ${plural(rows, "row")}`, icon: "eyeOff", disabled: ro, run: () => hideDims("row", true) }, { label: "Unhide rows", icon: "eye", disabled: ro, run: () => hideDims("row", false) }, { label: "Fit row height", disabled: ro, run: () => autofit("row", s.r1) });
    if (e.area === "col") items.push("-", { label: `Hide ${plural(cols, "column")}`, icon: "eyeOff", disabled: ro, run: () => hideDims("col", true) }, { label: "Unhide columns", icon: "eye", disabled: ro, run: () => hideDims("col", false) }, { label: "Fit column width", disabled: ro, run: () => autofit("col", s.c1) });
    items.push(
      "-",
      { label: "Sort A → Z", icon: "sortAsc", disabled: ro, run: () => sortRange(1) },
      { label: "Sort Z → A", icon: "sortDesc", disabled: ro, run: () => sortRange(-1) },
      { label: wb.filter(activeId) ? "Remove filter" : "Filter", icon: "filter", disabled: ro, run: toggleFilter },
      "-",
      { label: wb.note(activeId, grid.sel.ar, grid.sel.ac) ? "Edit note" : "Insert note", icon: "note", keys: isMac ? "⇧F2" : "Shift+F2", disabled: ro, run: editNote },
      { label: "Insert link", icon: "link", keys: `${ctrl}K`, disabled: ro, run: insertLink },
      { label: "Insert chart", icon: "chart", disabled: ro, run: () => charts && charts.create() },
      "-",
      { label: "Clear contents", icon: "clear", keys: "Delete", disabled: ro, run: clearCells },
      { label: "Clear formatting", disabled: ro, run: clearFormats },
    );
    menu(at, items);
  }

  // ---------- toolbar ----------
  const tb = {};
  function tbButton(name, label, run, { toggle = false, text = null } = {}) {
    const b = h("button", { type: "button", class: "sx-tb" + (text ? " sx-tb-text" : ""), title: label, "aria-label": label, ...(toggle ? { "aria-pressed": "false" } : {}) }, [text ? h("span", { text }) : icon(name), ...(text ? [icon("chevron", 14)] : [])]);
    b.addEventListener("mousedown", (e) => e.preventDefault()); // keep the edit/selection focus
    b.addEventListener("click", (e) => { if (editing && !["undo", "redo"].includes(name)) commitEdit({ move: false }); run(e.currentTarget); });
    tb[name] = b;
    return b;
  }
  function drop(name, label, items) {
    return tbButton(name, label, (b) => menu(b, typeof items === "function" ? items() : items));
  }
  const sep = () => h("span", { class: "sx-tb-sep", "aria-hidden": "true" });
  const ctrlKey = isMac ? "⌘" : "Ctrl+";
  function buildToolbar() {
    const formatItems = () => {
      const current = styleAt().nf || "General";
      return [...NUMBER_FORMATS.map((f) => ({ label: f.label, checked: f.id === current, keys: f.id === "General" ? "" : display(f.id.includes("yy") ? todaySerial() : f.id.includes("h:") ? 0.6 : 1234.5, f.id).text, run: () => applyStyle({ nf: f.id === "General" ? null : f.id }) })),
        "-", { label: "Custom format…", run: customFormat }];
    };
    const fontItems = () => FONTS.map((f) => ({ label: f, checked: (styleAt().ff || "Geist") === f, run: () => applyStyle({ ff: f === "Geist" ? null : f }) }));
    const sizeItems = () => SIZES.map((s) => ({ label: String(s), checked: (styleAt().fs || 11) === s, run: () => applyStyle({ fs: s === 11 ? null : s }) }));
    const groups = [
      [tbButton("undo", `Undo (${ctrlKey}Z)`, doUndo), tbButton("redo", `Redo (${ctrlKey}${isMac ? "⇧Z" : "Y"})`, redo), tbButton("painter", "Copy formatting (click, then select where it goes)", startPainter, { toggle: true })],
      [drop("numfmt", "Number format", formatItems), tbButton("currency", "Format as cedis (GH₵)", () => applyStyle({ nf: '"GH₵"#,##0.00' })), tbButton("percent", "Format as percent", () => applyStyle({ nf: "0%" })),
        tbButton("decLess", "Fewer decimal places", () => applyStyle({ nf: changeDecimals(effectiveFormat(), -1) })), tbButton("decMore", "More decimal places", () => applyStyle({ nf: changeDecimals(effectiveFormat(), 1) }))],
      [tbButton("font", "Font", (b) => menu(b, fontItems()), { text: "Geist" }), tbButton("size", "Font size", (b) => menu(b, sizeItems()), { text: "11" })],
      [tbButton("bold", `Bold (${ctrlKey}B)`, () => toggleStyle("b"), { toggle: true }), tbButton("italic", `Italic (${ctrlKey}I)`, () => toggleStyle("i"), { toggle: true }),
        tbButton("underline", `Underline (${ctrlKey}U)`, () => toggleStyle("u"), { toggle: true }), tbButton("strike", "Strikethrough", () => toggleStyle("s"), { toggle: true }),
        tbButton("color", "Text colour", (b) => { closeMenus(); const r = b.getBoundingClientRect(); const pop = h("div", { class: "sx-pop" }, [colorGrid((c) => applyStyle({ fc: c }))]); place(pop, { left: r.left, top: r.bottom + 4 }); }),
        tbButton("fill", "Fill colour", (b) => { closeMenus(); const r = b.getBoundingClientRect(); const pop = h("div", { class: "sx-pop" }, [colorGrid((c) => applyStyle({ bg: c }))]); place(pop, { left: r.left, top: r.bottom + 4 }); })],
      [drop("borders", "Borders", () => [
        ...[["all", "All borders"], ["outer", "Outside borders"], ["inner", "Inside borders"], ["top", "Top"], ["bottom", "Bottom"], ["left", "Left"], ["right", "Right"], ["none", "No borders"]].map(([k, l]) => ({ label: l, run: () => applyBorders(k) })),
        "-",
        { label: "Line", sub: () => ["thin", "medium", "thick", "dashed", "dotted"].map((w) => h("button", { type: "button", class: "sx-menu-item", onclick: () => { borderWeight = w; closeMenus(); } }, [h("span", { class: "sx-menu-check" }, [w === borderWeight ? icon("check", 14) : ""]), w[0].toUpperCase() + w.slice(1)])) },
        { label: "Colour", sub: () => colorGrid((c) => { borderColor = c || "#202020"; }, false) },
      ]),
      drop("merge", "Merge cells", () => [
        { label: "Merge all", run: () => mergeCells("all") }, { label: "Merge and centre", run: () => mergeCells("center") },
        { label: "Merge across rows", run: () => mergeCells("across") }, { label: "Merge down columns", run: () => mergeCells("down") }, { label: "Unmerge", run: () => mergeCells("unmerge") },
      ])],
      [tbButton("left", "Align left", () => applyStyle({ ha: styleAt().ha === "left" ? null : "left" }), { toggle: true }), tbButton("center", "Centre", () => applyStyle({ ha: styleAt().ha === "center" ? null : "center" }), { toggle: true }),
        tbButton("right", "Align right", () => applyStyle({ ha: styleAt().ha === "right" ? null : "right" }), { toggle: true }),
        drop("middle", "Vertical alignment", () => [["top", "Top"], ["middle", "Middle"], ["bottom", "Bottom"]].map(([v, l]) => ({ label: l, checked: (styleAt().va || "bottom") === v, run: () => applyStyle({ va: v === "bottom" ? null : v }) }))),
        tbButton("wrap", "Wrap text", () => applyStyle({ wrap: styleAt().wrap ? null : true }), { toggle: true }),
        tbButton("outdent", "Decrease indent", () => applyStyle({ indent: Math.max(0, (styleAt().indent || 0) - 1) || null })), tbButton("indent", "Increase indent", () => applyStyle({ indent: Math.min(10, (styleAt().indent || 0) + 1) }))],
      [drop("sum", "Quick formulas", () => ["SUM", "AVERAGE", "COUNT", "MAX", "MIN"].map((f) => ({ label: f[0] + f.slice(1).toLowerCase(), run: () => autoSum(f) })).concat(["-", { label: "More functions…", run: functionPicker }])),
        tbButton("sortAsc", "Sort A → Z", () => sortRange(1)), tbButton("sortDesc", "Sort Z → A", () => sortRange(-1)), tbButton("filter", `Filter (${ctrlKey}${isMac ? "⇧L" : "Shift+L"})`, toggleFilter, { toggle: true }),
        tbButton("chart", "Insert chart", () => charts && charts.create()), tbButton("rules", "Conditional formatting", openRules), tbButton("validate", "Dropdown lists", openValidation),
        tbButton("note", "Insert note", editNote), drop("freeze", "Freeze rows and columns", () => {
          const fr = wb.freeze(activeId);
          return [
            { label: "Freeze top row", checked: fr.rows === 1, run: () => freeze("row") }, { label: "Freeze first column", checked: fr.cols === 1, run: () => freeze("col") },
            { label: `Freeze up to ${a1(grid.sel.ar, grid.sel.ac)}`, run: () => freeze("here"), disabled: !grid.sel.ar && !grid.sel.ac },
            { label: "Unfreeze", disabled: !fr.rows && !fr.cols, run: () => freeze("none") },
          ];
        })],
      [tbButton("search", `Find and replace (${ctrlKey}F)`, () => openFind(!readOnly)), tbButton("keyboard", "Keyboard shortcuts", shortcutsHelp)],
    ];
    toolbar.replaceChildren(...groups.flatMap((g, i) => (i ? [sep(), ...g] : g)));
    if (readOnly) toolbar.querySelectorAll(".sx-tb").forEach((b) => { if (!["search", "keyboard"].includes(Object.keys(tb).find((k) => tb[k] === b))) b.disabled = true; });
  }
  function effectiveFormat() {
    const st = styleAt();
    if (st.nf) return st.nf;
    const input = wb.input(activeId, grid.sel.ar, grid.sel.ac);
    return (input !== undefined && inferredFormat(activeId, input)) || "General";
  }
  function customFormat() {
    const input = h("input", { class: "sx-input", value: styleAt().nf || "", placeholder: '#,##0.00;[Red]-#,##0.00', "aria-label": "Number format code" });
    const sample = h("div", { class: "sx-muted" });
    const v = calc.value(activeId, grid.sel.ar, grid.sel.ac);
    const show = () => { sample.textContent = "Preview: " + display(typeof v === "number" ? v : 1234.5678, input.value || "General").text; };
    input.addEventListener("input", show);
    show();
    const r = tb.numfmt.getBoundingClientRect();
    const save = () => { applyStyle({ nf: input.value.trim() || null }); closeMenus(); focusGrid(); };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); });
    popover({ left: r.left, top: r.bottom + 4 }, [h("div", { class: "sx-pop-title", text: "Custom number format" }), input, sample, h("p", { class: "sx-muted sx-small", text: 'Excel codes: 0 digit, # optional digit, "text", dd/mm/yyyy, [Red] colour, ; separates positive;negative;zero.' }), h("div", { class: "sx-row sx-end" }, [h("button", { type: "button", class: "sx-btn sx-primary", text: "Apply", onclick: save })])]);
    input.focus();
  }
  // Σ: a total under (or beside) the selected numbers, or a formula waiting for its range
  function autoSum(fn) {
    if (readOnly) return;
    const s = selRange();
    if (s.r1 !== s.r2 || s.c1 !== s.c2) {
      const below = s.r2 + 1;
      const changes = [];
      for (let c = s.c1; c <= s.c2; c++) changes.push({ r: below, c, input: `=${fn}(${a1(s.r1, c)}:${a1(s.r2, c)})` });
      wb.setCells(activeId, changes, LOCAL);
      return;
    }
    // A single cell: guess the numbers above it (or to its left)
    let r = s.r1 - 1;
    while (r >= 0 && typeof calc.value(activeId, r, s.c1) === "number") r--;
    if (r < s.r1 - 1) { startEdit(`=${fn}(${a1(r + 1, s.c1)}:${a1(s.r1 - 1, s.c1)})`, { caret: "end" }); return; }
    let c = s.c1 - 1;
    while (c >= 0 && typeof calc.value(activeId, s.r1, c) === "number") c--;
    if (c < s.c1 - 1) { startEdit(`=${fn}(${a1(s.r1, c + 1)}:${a1(s.r1, s.c1 - 1)})`, { caret: "end" }); return; }
    startEdit(`=${fn}(`, { caret: "end" });
  }
  // Format painter: copy the active cell's formatting to the next selection
  let painter = null;
  function startPainter() {
    if (readOnly) return;
    if (painter) { painter = null; tb.painter.setAttribute("aria-pressed", "false"); return; }
    const s = selRange();
    const styles = [];
    for (let r = s.r1; r <= s.r2; r++) { const row = []; for (let c = s.c1; c <= s.c2; c++) row.push(wb.style(activeId, r, c) || null); styles.push(row); }
    painter = { styles };
    tb.painter.setAttribute("aria-pressed", "true");
    const once = () => {
      grid.scroller.removeEventListener("pointerup", once);
      setTimeout(() => {
        if (!painter) return;
        const t = selRange();
        const changes = [];
        eachCell(t, (r, c) => { const st = painter.styles[(r - t.r1) % painter.styles.length][(c - t.c1) % painter.styles[0].length]; changes.push({ r, c, style: st, replaceStyle: true }); });
        wb.setCells(activeId, changes, LOCAL);
        painter = null;
        tb.painter.setAttribute("aria-pressed", "false");
      }, 0);
    };
    grid.scroller.addEventListener("pointerup", once);
  }
  function updateToolbarState() {
    if (!tb.bold) return;
    const st = styleAt();
    const press = (name, on) => tb[name] && tb[name].setAttribute("aria-pressed", String(Boolean(on)));
    press("bold", st.b); press("italic", st.i); press("underline", st.u); press("strike", st.s); press("wrap", st.wrap);
    press("left", st.ha === "left"); press("center", st.ha === "center"); press("right", st.ha === "right");
    press("filter", wb.filter(activeId));
    tb.font.querySelector("span").textContent = st.ff || "Geist";
    tb.size.querySelector("span").textContent = String(st.fs || 11);
    tb.color.style.setProperty("--sx-swatch", st.fc || "currentColor");
    tb.fill.style.setProperty("--sx-swatch", st.bg || "transparent");
    tb.undo.disabled = readOnly || !undo.canUndo();
    tb.redo.disabled = readOnly || !undo.canRedo();
  }
  function doUndo() { if (readOnly) return; undo.undo(); }
  function redo() { if (readOnly) return; undo.redo(); }
  // Undo brings back the selection the change was made with
  undo.on("stack-item-added", (e) => { e.stackItem.meta.set("sel", { sheet: activeId, ...grid.sel }); updateToolbarState(); });
  undo.on("stack-item-popped", (e) => {
    const sel = e.stackItem.meta.get("sel");
    if (sel && wb.sheet(sel.sheet)) { if (sel.sheet !== activeId) setActive(sel.sheet); grid.select(sel); }
    updateToolbarState();
  });

  function shortcutsHelp() {
    const k = isMac ? "⌘" : "Ctrl";
    const rows = [
      ["Edit the cell", "Enter or F2"], ["Line break in a cell", isMac ? "⌥ Enter" : "Alt + Enter"], ["Same entry in every selected cell", `${k} + Enter`], ["Cancel editing", "Esc"],
      ["Jump to the edge of the data", `${k} + arrow`], ["Extend the selection", "Shift + arrow"], ["Select the table, then everything", `${k} + A`], ["Select column / row", `${k} + Space / Shift + Space`],
      ["Fill down / right", `${k} + D / ${k} + R`], ["Absolute reference ($A$1)", "F4 while typing"], ["Today's date / the time", `${k} + ; / ${k} + Shift + ;`],
      ["Bold / italic / underline", `${k} + B / I / U`], ["Clear formatting", `${k} + \\`], ["Note", "Shift + F2"], ["Link", `${k} + K`], ["Filter", `${k} + Shift + L`],
      ["Find / replace", `${k} + F / ${k} + H`], ["Undo / redo", `${k} + Z / ${k} + ${isMac ? "Shift + Z" : "Y"}`], ["Zoom", `${k} + scroll, ${k} + = / −`], ["Dropdown list", "Alt + ↓"],
    ];
    openSide("shortcuts", "Keyboard shortcuts", [h("dl", { class: "sx-keys-list" }, rows.flatMap(([a, b]) => [h("dt", { text: a }), h("dd", {}, [h("kbd", { text: b })])]))]);
  }

  // ---------- status bar ----------
  const updateStats = throttle(() => {
    const s = isWhole() ? usedSel() : selRange();
    const size = (s.r2 - s.r1 + 1) * (s.c2 - s.c1 + 1);
    if (size <= 1) { statusSel.replaceChildren(); return; }
    let sum = 0, count = 0, nums = 0, min = Infinity, max = -Infinity;
    const visit = (r, c) => {
      if (filterHidden.has(r)) return;
      const v = calc.value(activeId, r, c);
      if (v === null || v === "") return;
      count++;
      if (typeof v === "number") { nums++; sum += v; if (v < min) min = v; if (v > max) max = v; }
    };
    if (size > 200000) filledIn(s).forEach(({ r, c }) => visit(r, c)); else eachCell(s, visit);
    const nf = styleAt().nf;
    const fmt = (n) => (nf && !/[dmy]/i.test(nf) ? display(n, nf).text : fmtNumber(n));
    const item = (label, v) => h("button", { type: "button", class: "sx-stat", title: "Copy", onclick: () => navigator.clipboard && navigator.clipboard.writeText(String(v)).then(() => toast(`Copied ${label.toLowerCase()}`)).catch(() => {}) }, [h("span", { text: label + " " }), h("b", { text: typeof v === "number" ? fmt(v) : v })]);
    statusSel.replaceChildren(...(nums ? [item("Sum", sum), item("Average", sum / nums), item("Min", min), item("Max", max)] : []), item("Count", count));
  }, 120);

  // ---------- zoom ----------
  function setZoom(z) {
    const next = Math.max(0.5, Math.min(2, Math.round(z * 10) / 10));
    grid.setZoom(next);
    zoomLabel.textContent = `${Math.round(next * 100)}%`;
    try { localStorage.setItem("kowari-sheet-zoom", String(next)); } catch (e) {}
    positionEditor();
  }
  zoomLabel.addEventListener("click", () => setZoom(1));

  // ---------- name box ----------
  nameBox.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { nameBox.blur(); focusGrid(); return; }
    if (e.key !== "Enter") return;
    e.preventDefault();
    const text = nameBox.value.trim();
    const rg = parseRange(text);
    if (!rg) { toast(`“${text}” isn't a cell or range. Try B12 or A1:D20.`); return; }
    if (rg.sheet) { const s = wb.sheetByName(rg.sheet); if (!s) { toast(`There's no sheet called “${rg.sheet}”.`); return; } if (s.id !== activeId) setActive(s.id); }
    reach = { rows: Math.max(reach.rows, rg.r2 + 1), cols: Math.max(reach.cols, rg.c2 + 1) };
    dimCache = dims();
    grid.layout();
    grid.select({ r1: rg.r1, c1: rg.c1, r2: rg.r2, c2: rg.c2, ar: rg.r1, ac: rg.c1 });
    focusGrid();
  });
  nameBox.addEventListener("focus", () => nameBox.select());

  // ---------- theme ----------
  const themeObserver = new MutationObserver(() => { grid.readTheme(); charts && charts.render(); });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  // ---------- toast ----------
  function toast(text) {
    if (window.Kowari && window.Kowari.toast) window.Kowari.toast(text);
    else announce(text);
  }

  // ---------- charts ----------
  const charts = mountCharts({
    grid, wb, calc, Y, LOCAL, h, icon, toast, readOnly,
    activeId: () => activeId, selection: () => (isWhole() ? usedSel() : selRange()), currentRegion,
    openSide, closeSide, sideKind: () => sideKind, menu, confirmBox,
  });

  // ---------- start ----------
  function start() {
    if (destroyed) return;
    const meta = ydoc.getMap("meta");
    if (!meta.get("initialized") && !wb.ready && !readOnly) {
      wb.initialize(templateSheets(template), template);
      meta.set("kind", "sheet");
    }
    if (!wb.ready) { onStatus && onStatus("empty"); return; }
    primeAll();
    buildToolbar();
    try { const z = Number(localStorage.getItem("kowari-sheet-zoom")); if (z >= 0.5 && z <= 2) grid.setZoom(z); } catch (e) {}
    zoomLabel.textContent = `${Math.round(grid.zoom * 100)}%`;
    const first = wb.sheets().find((s) => !s.hidden) || wb.sheets()[0];
    setActive(first.id);
    focusGrid();
    onReady && onReady(api);
  }
  let started = false;
  provider.once("synced", () => { if (!started) { started = true; start(); } });
  // Offline or slow: start from what's in memory after a moment (the template is only added once synced)
  setTimeout(() => { if (!started && wb.ready) { started = true; start(); } }, 4000);

  const api = {
    wb, calc, grid, provider, ydoc,
    get activeId() { return activeId; },
    setActive,
    peers,
    follow(peer) { if (peer.sel && wb.sheet(peer.sel.sheet)) { if (peer.sel.sheet !== activeId) setActive(peer.sel.sheet); grid.select({ ...peer.sel, ar: peer.sel.r1, ac: peer.sel.c1 }); } },
    undo: doUndo, redo,
    openFind, shortcutsHelp, functionPicker,
    // Whole sheets as plain data (export, versions)
    dump: () => wb.sheets().map((s) => ({ id: s.id, hidden: s.hidden, ...wb.dumpSheet(s.id) })),
    replaceAll: (sheets) => { wb.replaceAll(sheets, LOCAL); const first = wb.sheets()[0]; if (first) setActive(first.id); },
    addSheets: (sheets) => { let last = null; ydoc.transact(() => { for (const s of sheets) last = wb.addSheet(s.name, { data: s, origin: LOCAL }); }, LOCAL); if (last) setActive(last); },
    // A saved version's workbook, read from its binary state
    readVersion(bytes) {
      const doc = new Y.Doc();
      Y.applyUpdate(doc, bytes);
      const old = openWorkbook(doc, Y);
      const out = old.sheets().map((s) => ({ id: s.id, hidden: s.hidden, ...old.dumpSheet(s.id) }));
      doc.destroy();
      return out;
    },
    display: (id, r, c) => cellView(id, r, c),
    // The number format a cell shows with: its own, or the one worked out from what was typed or the formula
    formatOf: (id, r, c) => { const st = wb.style(id, r, c); if (st && st.nf) return st.nf; const input = wb.input(id, r, c); return input !== undefined ? inferredFormat(id, input) : null; },
    // Excel and CSV (loaded on first use)
    async exportXlsx(title) { return (await import("./sheet-io.js")).exportXlsx(api, title); },
    async exportCsv(title) { return (await import("./sheet-io.js")).exportCsv(api, title); },
    async importFile(file) { return (await import("./sheet-io.js")).importFile(file); },
    focus: focusGrid,
    destroy() {
      destroyed = true;
      leave();
      window.removeEventListener("pagehide", leave);
      themeObserver.disconnect();
      charts && charts.destroy();
      grid.destroy();
      undo.destroy();
      provider.destroy();
      ydoc.destroy();
    },
  };
  return api;
}
