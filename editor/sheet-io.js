// Excel (.xlsx) and CSV in and out. ExcelJS is large, so this file loads only when someone imports or downloads.
// Kept: values, formulas (with their results), number formats, fonts, fills, alignment, borders, merges, column
// widths, row heights, hidden rows/columns, frozen panes, notes, dropdown lists, conditional formatting, tab
// colours, hidden sheets and charts (added by sheet-xlsx-charts.js, since ExcelJS can't create them).
import { a1, parseRange, formatRange, key } from "../lib/sheets/address.js";
import { readInput, display, isError, toSerial } from "../lib/sheets/values.js";
import { parseDelimited } from "../lib/sheets/clipboard.js";
import { cleanSheetName } from "../lib/sheets/model.js";

let ExcelJS = null;
async function excel() {
  if (!ExcelJS) {
    const mod = await import("exceljs/dist/exceljs.min.js");
    ExcelJS = mod.default || mod.ExcelJS || window.ExcelJS;
  }
  return ExcelJS;
}

const PX_PER_CHAR = 7;
const toArgb = (c) => {
  if (!c) return null;
  let m = /^#([0-9a-f]{3})$/i.exec(c);
  if (m) return "FF" + m[1].split("").map((x) => x + x).join("").toUpperCase();
  m = /^#([0-9a-f]{6})$/i.exec(c);
  if (m) return "FF" + m[1].toUpperCase();
  m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(c);
  if (m) return "FF" + [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, "0")).join("").toUpperCase();
  return null;
};
const fromArgb = (color) => (color && typeof color.argb === "string" && color.argb.length >= 6 ? "#" + color.argb.slice(-6).toLowerCase() : null);
const BORDER_STYLES = { thin: "thin", medium: "medium", thick: "thick", dashed: "dashed", dotted: "dotted" };
const download = (blob, name) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
const fileName = (title, ext) => `${String(title || "Spreadsheet").replace(/[\\/:*?"<>|]+/g, " ").trim() || "Spreadsheet"}.${ext}`;

// ---------- export ----------
// Functions newer than Excel 2007 are stored with a prefix in .xlsx files; without it Excel shows #NAME?
const XLWS = new Set(["SORT", "FILTER"]);
const XLFN = new Set(["XLOOKUP", "XMATCH", "UNIQUE", "SEQUENCE", "SORTBY", "RANDARRAY", "IFS", "SWITCH", "TEXTJOIN", "CONCAT", "MAXIFS", "MINIFS", "IFNA", "DAYS", "ISOWEEKNUM",
  "STDEV.S", "STDEV.P", "VAR.S", "VAR.P", "MODE.SNGL", "MODE.MULT", "PERCENTILE.INC", "PERCENTILE.EXC", "QUARTILE.INC", "QUARTILE.EXC", "RANK.EQ", "RANK.AVG",
  "NORM.DIST", "NORM.INV", "NORM.S.DIST", "NORM.S.INV", "T.TEST", "T.DIST", "T.INV", "T.INV.2T", "CHISQ.TEST", "F.TEST", "COVARIANCE.S", "COVARIANCE.P", "CEILING.MATH", "FLOOR.MATH",
  "AGGREGATE", "NUMBERVALUE", "UNICHAR", "UNICODE", "XOR", "IFERROR.NA", "FORECAST.LINEAR", "CONFIDENCE.NORM", "CONFIDENCE.T", "BINOM.DIST", "POISSON.DIST", "EXPON.DIST", "GAMMA.DIST", "LOGNORM.DIST", "WEIBULL.DIST", "BITAND", "BITOR", "BITXOR", "ARABIC", "BASE", "DECIMAL", "SHEET", "SHEETS", "FORMULATEXT", "ISFORMULA", "LET", "LAMBDA", "TEXTBEFORE", "TEXTAFTER", "TEXTSPLIT", "VSTACK", "HSTACK", "TAKE", "DROP", "CHOOSECOLS", "CHOOSEROWS", "TOCOL", "TOROW", "WRAPROWS", "WRAPCOLS", "EXPAND"]);
export function excelFormula(f) {
  return String(f).replace(/("(?:[^"]|"")*")|(?<![A-Za-z0-9_.])([A-Za-z][A-Za-z0-9.]*)\(/g, (m, str, name) => {
    if (str) return str;
    const up = name.toUpperCase();
    return XLWS.has(up) ? `_xlfn._xlws.${up}(` : XLFN.has(up) ? `_xlfn.${up}(` : m;
  });
}

export async function exportXlsx(sheet, title) {
  const X = await excel();
  const book = new X.Workbook();
  book.creator = "Kowari";
  book.created = new Date();
  book.calcProperties.fullCalcOnLoad = true;
  let charts = 0;
  for (const s of sheet.dump()) {
    const ws = book.addWorksheet(s.name, { properties: s.color ? { tabColor: { argb: toArgb(s.color) } } : {}, state: s.hidden ? "hidden" : "visible" });
    charts += (s.charts || []).length;
    // Spilled cells are left for Excel to recalculate; their anchors become array formulas over the spill area
    const spilledInto = new Set();
    for (const [k, input] of Object.entries(s.cells || {})) {
      const [r, c] = k.split(":").map(Number);
      const cell = ws.getCell(r + 1, c + 1);
      const v = sheet.calc.value(s.id, r, c);
      const result = isError(v) ? { error: v.error } : v === null ? undefined : v;
      if (input[0] === "=") {
        const area = sheet.calc.spillAreas.get(sheet.calc.k(s.id, r, c));
        const spills = sheet.calc.spillsBy.get(sheet.calc.k(s.id, r, c));
        if (area && spills && (area.r2 > area.r1 || area.c2 > area.c1)) {
          cell.value = { formula: excelFormula(input.slice(1)), result: Array.isArray(result) ? undefined : result, shareType: "array", ref: `${a1(area.r1, area.c1)}:${a1(area.r2, area.c2)}` };
          for (let rr = area.r1; rr <= area.r2; rr++) for (let cc = area.c1; cc <= area.c2; cc++) if (rr !== r || cc !== c) spilledInto.add(key(rr, cc));
        } else cell.value = { formula: excelFormula(input.slice(1)), result };
        // A format Kowari works out for a formula (a date from TODAY(), cedis from the cells it adds up) goes in too
        const inferred = !(s.styles[k] && s.styles[k].nf) && sheet.formatOf ? sheet.formatOf(s.id, r, c) : null;
        if (inferred) cell.numFmt = inferred;
      } else {
        const read = readInput(input);
        if (read.kind === "number") {
          const date = read.format && /[dmy]/i.test(read.format) && !/^[0#]/.test(read.format);
          cell.value = date ? excelDate(read.value) : read.value;
          if (read.format && !(s.styles[k] && s.styles[k].nf)) cell.numFmt = read.format;
        } else if (read.kind === "boolean") cell.value = read.value;
        else cell.value = read.value;
      }
    }
    for (const k of spilledInto) { const [r, c] = k.split(":").map(Number); if (!(s.cells || {})[k]) ws.getCell(r + 1, c + 1).value = null; }
    for (const [k, st] of Object.entries(s.styles || {})) {
      const [r, c] = k.split(":").map(Number);
      applyExcelStyle(ws.getCell(r + 1, c + 1), st);
    }
    for (const [k, note] of Object.entries(s.notes || {})) { const [r, c] = k.split(":").map(Number); ws.getCell(r + 1, c + 1).note = note; }
    for (const [c, info] of Object.entries(s.cols || {})) {
      const col = ws.getColumn(Number(c) + 1);
      if (info.w) col.width = Math.max(1, (info.w - 5) / PX_PER_CHAR);
      if (info.hidden) col.hidden = true;
    }
    for (const [r, info] of Object.entries(s.rows || {})) {
      const row = ws.getRow(Number(r) + 1);
      if (info.h) row.height = info.h * 0.75;
      if (info.hidden) row.hidden = true;
    }
    for (const [k, m] of Object.entries(s.merges || {})) { const [r, c] = k.split(":").map(Number); try { ws.mergeCells(r + 1, c + 1, m.r2 + 1, m.c2 + 1); } catch { /* overlapping merge from an old edit */ } }
    if (s.freeze && (s.freeze.rows || s.freeze.cols)) ws.views = [{ state: "frozen", xSplit: s.freeze.cols || 0, ySplit: s.freeze.rows || 0 }];
    for (const v of s.validation || []) {
      const formula = Array.isArray(v.list) ? `"${v.list.join(",").replace(/"/g, "")}"` : v.source;
      if (!formula || formula.length > 255) continue;
      ws.dataValidations.add(v.range, { type: "list", allowBlank: true, formulae: [formula] });
    }
    for (const rule of s.rules || []) {
      const x = excelRule(rule);
      if (x) ws.addConditionalFormatting({ ref: rule.range, rules: [x] });
    }
    if (s.filter && s.filter.range) ws.autoFilter = s.filter.range;
  }
  let bytes = new Uint8Array(await book.xlsx.writeBuffer());
  // Charts are added to the file afterwards (ExcelJS can't write them), linked to the same cells
  if (charts) {
    const { addCharts, chartRefs } = await import("./sheet-xlsx-charts.js");
    const valueAt = (name, r, c) => { const x = sheet.wb.sheetByName(name); return x ? sheet.calc.value(x.id, r, c) : null; };
    bytes = addCharts(bytes, sheet.dump().map((s) => ({ name: s.name, charts: (s.charts || []).map((ch) => ({ ...ch, refs: chartRefs(ch, s.name, valueAt) })) })));
  }
  download(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), fileName(title, "xlsx"));
  return { charts };
}
// Serial dates as JS dates in UTC (what ExcelJS expects)
const excelDate = (serial) => new Date(Date.UTC(1899, 11, 30) + Math.round(serial * 86400000));
function applyExcelStyle(cell, st) {
  const font = {};
  if (st.b) font.bold = true;
  if (st.i) font.italic = true;
  if (st.u) font.underline = true;
  if (st.s) font.strike = true;
  if (st.fc && toArgb(st.fc)) font.color = { argb: toArgb(st.fc) };
  if (st.fs) font.size = st.fs;
  if (st.ff) font.name = st.ff;
  if (Object.keys(font).length) cell.font = { name: "Calibri", size: 11, ...font };
  if (st.bg && toArgb(st.bg)) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: toArgb(st.bg) } };
  const al = {};
  if (st.ha) al.horizontal = st.ha;
  if (st.va) al.vertical = st.va;
  if (st.wrap) al.wrapText = true;
  if (st.indent) al.indent = st.indent;
  if (Object.keys(al).length) cell.alignment = al;
  if (st.nf) cell.numFmt = st.nf;
  if (st.bd) {
    const border = {};
    for (const [side, name] of [["t", "top"], ["b", "bottom"], ["l", "left"], ["r", "right"]]) {
      if (!st.bd[side]) continue;
      const [w, color] = String(st.bd[side]).split(" ");
      border[name] = { style: BORDER_STYLES[w] || "thin", ...(toArgb(color) ? { color: { argb: toArgb(color) } } : {}) };
    }
    cell.border = border;
  }
}
function excelRule(rule) {
  const style = {};
  const st = rule.style || {};
  if (st.bg && toArgb(st.bg)) style.fill = { type: "pattern", pattern: "solid", bgColor: { argb: toArgb(st.bg) } };
  if (st.fc || st.b) style.font = { ...(st.fc && toArgb(st.fc) ? { color: { argb: toArgb(st.fc) } } : {}), ...(st.b ? { bold: true } : {}) };
  const rg = parseRange(rule.range);
  if (!rg) return null;
  const tl = a1(rg.r1, rg.c1);
  const abs = `$${formatRange({ ...rg, sheet: undefined }).replace(/([A-Z]+)(\d+)/g, "$1$$$2")}`;
  const q = (v) => (v !== undefined && v !== "" && !Number.isFinite(Number(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  switch (rule.type) {
    case "gt": return { type: "cellIs", operator: "greaterThan", formulae: [q(rule.value)], style };
    case "lt": return { type: "cellIs", operator: "lessThan", formulae: [q(rule.value)], style };
    case "between": return { type: "cellIs", operator: "between", formulae: [q(rule.value), q(rule.value2)], style };
    case "eq": return { type: "cellIs", operator: "equal", formulae: [q(rule.value)], style };
    case "ne": return { type: "cellIs", operator: "notEqual", formulae: [q(rule.value)], style };
    case "text": return { type: "containsText", operator: "containsText", text: String(rule.value), style };
    case "blank": return { type: "expression", formulae: [`LEN(TRIM(${tl}))=0`], style };
    case "notblank": return { type: "expression", formulae: [`LEN(TRIM(${tl}))>0`], style };
    case "error": return { type: "expression", formulae: [`ISERROR(${tl})`], style };
    case "top": return { type: "top10", rank: Number(rule.value) || 10, style };
    case "bottom": return { type: "top10", rank: Number(rule.value) || 10, bottom: true, style };
    case "above": return { type: "aboveAverage", style };
    case "below": return { type: "aboveAverage", aboveAverage: false, style };
    case "duplicate": return { type: "expression", formulae: [`COUNTIF(${abs},${tl})>1`], style };
    case "formula": return { type: "expression", formulae: [String(rule.value || "").replace(/^=/, "")], style };
    case "scale": return { type: "colorScale", cfvo: [{ type: "min" }, { type: "max" }], color: [{ argb: "FFFFFFFF" }, { argb: toArgb(rule.color) || "FF2A78D6" }] };
    case "bar": return { type: "dataBar", minLength: 0, maxLength: 100, cfvo: [{ type: "min" }, { type: "max" }], color: { argb: toArgb(rule.color) || "FF2A78D6" } };
    default: return null;
  }
}

export function exportCsv(sheet, title) {
  const id = sheet.activeId;
  const e = sheet.wb.extent(id);
  const lines = [];
  for (let r = 0; r < e.rows; r++) {
    const row = [];
    for (let c = 0; c < e.cols; c++) {
      const v = sheet.calc.value(id, r, c);
      const st = sheet.wb.style(id, r, c) || {};
      const input = sheet.wb.input(id, r, c);
      const fmt = st.nf || (input && input[0] !== "=" ? readInput(input).format : null);
      // Dates and times as shown; other numbers in full, so the data stays exact
      const text = v === null ? "" : isError(v) ? v.error : typeof v === "number" ? (fmt && /[dmyh]/i.test(fmt) && !/^[0#]/.test(fmt) ? display(v, fmt).text : String(v)) : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : String(v);
      row.push(/[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
    }
    lines.push(row.join(","));
  }
  const name = sheet.wb.sheet(id).get("name");
  download(new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }), fileName(`${title} - ${name}`, "csv"));
}

// ---------- import ----------
async function xlsToXlsx(bytes) {
  const XLSX = await import("xlsx");
  let book;
  try { book = XLSX.read(bytes, { type: "array", cellFormula: true, cellStyles: true, cellNF: true, cellDates: true }); }
  catch { throw new Error("That file couldn't be read as an Excel 97–2003 (.xls) workbook."); }
  return new Uint8Array(XLSX.write(book, { bookType: "xlsx", type: "array", cellStyles: true }));
}
const MAX_IMPORT_CELLS = 500000;
// A typed value Kowari would read differently (a number-looking ID, a date-looking code) stays text
const asText = (s) => (readInput(s).kind === "text" ? s : "'" + s);

export async function importFile(file) {
  const name = file.name.replace(/\.[^.]+$/, "");
  if (/\.(csv|tsv|txt)$/i.test(file.name)) {
    const text = await file.text();
    const rows = parseDelimited(text.replace(/^﻿/, ""), /\.tsv$/i.test(file.name) ? "\t" : undefined);
    const cells = {};
    let n = 0;
    rows.forEach((row, r) => row.forEach((v, c) => { if (v !== "" && n++ < MAX_IMPORT_CELLS) cells[key(r, c)] = v; }));
    // CSV has no column widths: size each column to its longest value (first 2,000 rows), within limits
    const cols = {};
    const widest = [];
    rows.slice(0, 2000).forEach((row) => row.forEach((v, c) => { widest[c] = Math.max(widest[c] || 0, String(v).length); }));
    widest.forEach((len, c) => { const w = Math.min(320, Math.max(64, Math.round(len * 7.2 + 16))); if (Math.abs(w - 100) > 8) cols[c] = { w }; });
    return { sheets: [{ name: cleanSheetName(name) || "Sheet1", cells, styles: {}, cols, freeze: rows.length > 1 ? { rows: 1, cols: 0 } : null }], warnings: n > MAX_IMPORT_CELLS ? [`Only the first ${MAX_IMPORT_CELLS.toLocaleString()} cells were imported.`] : [] };
  }
  let bytes = new Uint8Array(await file.arrayBuffer());
  // Excel 97–2003 (.xls) files are converted to .xlsx first (SheetJS), then read like any workbook
  const ole = bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
  if (ole || /\.xls$/i.test(file.name)) bytes = await xlsToXlsx(bytes);
  else if (!/\.xlsx$/i.test(file.name) && !(bytes[0] === 0x50 && bytes[1] === 0x4b)) throw new Error("Choose an Excel workbook (.xlsx or .xls) or a CSV file.");
  const X = await excel();
  const book = new X.Workbook();
  try { await book.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)); } catch { throw new Error("That file couldn't be read as an Excel workbook."); }
  const warnings = [];
  const sheets = [];
  let total = 0;
  book.eachSheet((ws) => {
    const s = { name: cleanSheetName(ws.name) || `Sheet${sheets.length + 1}`, cells: {}, styles: {}, notes: {}, cols: {}, rows: {}, merges: {}, validation: [], rules: [] };
    if (ws.state && ws.state !== "visible") s.hidden = true;
    const tab = ws.properties && ws.properties.tabColor && fromArgb(ws.properties.tabColor);
    if (tab) s.color = tab;
    ws.eachRow({ includeEmpty: false }, (row, rn) => {
      if (row.height && Math.abs(row.height - 15) > 0.5) s.rows[rn - 1] = { h: Math.round(row.height / 0.75) };
      if (row.hidden) s.rows[rn - 1] = { ...(s.rows[rn - 1] || {}), hidden: true };
      row.eachCell({ includeEmpty: false }, (cell, cn) => {
        if (total >= MAX_IMPORT_CELLS) return;
        const k = key(rn - 1, cn - 1);
        const input = cellInput(cell);
        if (input !== null && input !== "") { s.cells[k] = input; total++; }
        const st = cellStyle(cell);
        if (st) s.styles[k] = st;
        const note = cell.note && (typeof cell.note === "string" ? cell.note : (cell.note.texts || []).map((t) => t.text).join(""));
        if (note) s.notes[k] = note.slice(0, 2000);
      });
    });
    if (total >= MAX_IMPORT_CELLS) warnings.push(`Only the first ${MAX_IMPORT_CELLS.toLocaleString()} cells were imported.`);
    (ws.columns || []).forEach((col, i) => {
      if (!col) return;
      const info = {};
      if (col.width && Math.abs(col.width - 8.43) > 0.2 && Math.abs(col.width - 9.140625) > 0.01) info.w = Math.round(col.width * PX_PER_CHAR + 5);
      if (col.hidden) info.hidden = true;
      if (Object.keys(info).length) s.cols[i] = info;
    });
    for (const m of (ws.model && ws.model.merges) || []) {
      const rg = parseRange(m);
      if (rg) s.merges[key(rg.r1, rg.c1)] = { r2: rg.r2, c2: rg.c2 };
    }
    const view = (ws.views || [])[0];
    if (view && view.state === "frozen") s.freeze = { rows: view.ySplit || 0, cols: view.xSplit || 0 };
    const dv = (ws.dataValidations && ws.dataValidations.model) || {};
    for (const [ref, v] of Object.entries(dv)) {
      if (!v || v.type !== "list" || !v.formulae || !v.formulae[0]) continue;
      for (const part of ref.split(/\s+/)) {
        const rg = parseRange(part.replace(/^range:/, ""));
        if (!rg) continue;
        const f = String(v.formulae[0]);
        const m = /^"(.*)"$/.exec(f);
        s.validation.push(m ? { range: formatRange(rg), list: m[1].split(",").map((x) => x.trim()).filter(Boolean) } : { range: formatRange(rg), source: f.replace(/^=/, "") });
      }
    }
    for (const cf of ws.conditionalFormattings || []) for (const rule of cf.rules || []) {
      const r = kowariRule(rule, cf.ref);
      if (r) s.rules.push(r); else warnings.push(`A conditional format on ${ws.name}!${cf.ref} isn't supported and was left out.`);
    }
    if (ws.autoFilter) {
      const ref = typeof ws.autoFilter === "string" ? ws.autoFilter : ws.autoFilter.from && ws.autoFilter.to ? `${ws.autoFilter.from}:${ws.autoFilter.to}` : null;
      if (ref && parseRange(ref)) s.filter = { range: ref, hide: {} };
    }
    sheets.push(s);
  });
  // Excel files may hold charts and images; ExcelJS reads neither, so say so
  if (book.worksheets.some((ws) => (ws.getImages ? ws.getImages().length : 0))) warnings.push("Images in the file weren't imported.");
  if (!sheets.length) throw new Error("That workbook has no sheets.");
  // Charts (ExcelJS doesn't read them): standard Excel charts become live Kowari charts on their sheets
  try {
    const { readCharts } = await import("./sheet-xlsx-charts.js");
    const found = readCharts(bytes);
    for (const s of sheets) {
      const list = found.charts[s.name] || Object.entries(found.charts).find(([n]) => cleanSheetName(n) === s.name)?.[1];
      if (!list) continue;
      // Size charts placed between two cells from this sheet's own column widths and row heights
      const colW = (c) => (s.cols[c] && s.cols[c].w) || 100, rowH = (r) => (s.rows[r] && s.rows[r].h) || 24;
      s.charts = list.map(({ to, ...ch }) => {
        if (!to) return ch;
        let w = to.dx - (ch.anchor.dx || 0), h = to.dy - (ch.anchor.dy || 0);
        for (let c = ch.anchor.c; c < to.c; c++) w += colW(c);
        for (let r = ch.anchor.r; r < to.r; r++) h += rowH(r);
        return { ...ch, w: Math.min(1200, Math.max(200, w)), h: Math.min(900, Math.max(150, h)) };
      });
    }
    if (found.skipped) warnings.push(`${found.skipped} chart${found.skipped === 1 ? "" : "s"} couldn't be read and ${found.skipped === 1 ? "was" : "were"} left out.`);
  } catch { warnings.push("The file's charts couldn't be read."); }
  return { sheets, warnings: [...new Set(warnings)].slice(0, 6) };
}
function cellInput(cell) {
  const v = cell.value;
  if (v === null || v === undefined) return null;
  if (typeof v === "object" && !(v instanceof Date)) {
    if (v.formula || v.sharedFormula) { const f = cell.formula || v.formula; return f ? "=" + String(f).replace(/^=/, "").replace(/_xlfn\.|_xlws\./g, "") : resultText(v.result); }
    if (v.richText) return asText(v.richText.map((t) => t.text).join(""));
    if (v.hyperlink) return `=HYPERLINK("${String(v.hyperlink).replace(/"/g, "%22")}","${String(v.text || v.hyperlink).replace(/"/g, "''")}")`;
    if (v.error) return v.error === "#N/A" ? "=NA()" : "'" + v.error;
    if ("text" in v) return asText(String(v.text));
    return null;
  }
  if (v instanceof Date) {
    const serial = (v.getTime() - Date.UTC(1899, 11, 30)) / 86400000;
    return String(Math.round(serial * 86400) / 86400);
  }
  if (typeof v === "number" || typeof v === "boolean") return String(v).toUpperCase();
  return asText(String(v));
}
const resultText = (r) => (r === null || r === undefined ? null : typeof r === "object" ? (r.error ? "'" + r.error : null) : String(r));
function cellStyle(cell) {
  const st = {};
  const f = cell.font || {};
  if (f.bold) st.b = true;
  if (f.italic) st.i = true;
  if (f.underline) st.u = true;
  if (f.strike) st.s = true;
  const fc = fromArgb(f.color);
  if (fc && fc !== "#000000") st.fc = fc;
  if (f.size && f.size !== 11) st.fs = Math.round(f.size);
  if (f.name && !["Calibri", "Aptos", "Aptos Narrow", "Arial"].includes(f.name)) st.ff = f.name;
  const fill = cell.fill;
  if (fill && fill.type === "pattern" && fill.pattern === "solid") { const bg = fromArgb(fill.fgColor); if (bg && bg !== "#ffffff") st.bg = bg; }
  const al = cell.alignment || {};
  if (["left", "center", "right"].includes(al.horizontal)) st.ha = al.horizontal;
  if (["top", "middle"].includes(al.vertical)) st.va = al.vertical;
  if (al.wrapText) st.wrap = true;
  if (al.indent) st.indent = Math.min(10, al.indent);
  if (cell.numFmt && cell.numFmt !== "General") st.nf = cell.numFmt;
  // Dates carry their format so they show as dates
  if (cell.value instanceof Date && !st.nf) st.nf = "dd/mm/yyyy";
  const b = cell.border;
  if (b) {
    const bd = {};
    for (const [name, side] of [["top", "t"], ["bottom", "b"], ["left", "l"], ["right", "r"]]) {
      const x = b[name];
      if (!x || !x.style) continue;
      const w = /thick|double/.test(x.style) ? "thick" : /medium/.test(x.style) ? "medium" : /dash/.test(x.style) ? "dashed" : /dot|hair/.test(x.style) ? "dotted" : "thin";
      bd[side] = `${w} ${fromArgb(x.color) || "#202020"}`;
    }
    if (Object.keys(bd).length) st.bd = bd;
  }
  return Object.keys(st).length ? st : null;
}
function kowariRule(rule, ref) {
  const range = String(ref).split(/\s+/)[0];
  if (!parseRange(range)) return null;
  const style = {};
  const st = rule.style || {};
  const bg = st.fill && (fromArgb(st.fill.bgColor) || fromArgb(st.fill.fgColor));
  if (bg) style.bg = bg;
  if (st.font && fromArgb(st.font.color)) style.fc = fromArgb(st.font.color);
  if (st.font && st.font.bold) style.b = true;
  const f = (rule.formulae || []).map((x) => String(x).replace(/^"|"$/g, ""));
  const base = { range, style: Object.keys(style).length ? style : { bg: "#fff1d6" } };
  switch (rule.type) {
    case "cellIs": {
      const op = { greaterThan: "gt", lessThan: "lt", between: "between", equal: "eq", notEqual: "ne" }[rule.operator];
      return op ? { ...base, type: op, value: f[0], ...(op === "between" ? { value2: f[1] } : {}) } : null;
    }
    case "containsText": return { ...base, type: "text", value: rule.text };
    case "top10": return { ...base, type: rule.bottom ? "bottom" : "top", value: rule.rank || 10 };
    case "aboveAverage": return { ...base, type: rule.aboveAverage === false ? "below" : "above" };
    case "expression": return f[0] ? { ...base, type: "formula", value: "=" + f[0] } : null;
    case "colorScale": return { range, type: "scale", color: fromArgb((rule.color || []).slice(-1)[0]) || "#2a78d6" };
    case "dataBar": return { range, type: "bar", color: fromArgb(rule.color) || "#2a78d6" };
    default: return null;
  }
}
