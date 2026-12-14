// Spreadsheets on the server: agents read and edit a workbook through the live room, in the same Yjs shape the
// editor uses (lib/sheets/model.js), so open editors update at once and the edit lands in the history.
import * as Y from "yjs";
import { openWorkbook } from "../lib/sheets/model.js";
import { parseRange, parseA1 } from "../lib/sheets/address.js";
import { templateSheets } from "../lib/sheets/templates.js";

export const isWorkbook = (doc) => Boolean(doc.getMap("workbook").get("order"));

export function readSheets(doc) {
  if (!isWorkbook(doc)) return null;
  const wb = openWorkbook(doc, Y);
  return wb.sheets().map((s) => ({ id: s.id, ...wb.dumpSheet(s.id) }));
}

export function cellCount(doc) {
  if (!isWorkbook(doc)) return 0;
  const wb = openWorkbook(doc, Y);
  return wb.sheets().reduce((n, s) => n + (wb.sheet(s.id).get("cells")?.size || 0), 0);
}

const MAX_CELLS = 20000;

// Returns null when the edit isn't a spreadsheet edit
export function applySheetEdit(doc, edit) {
  if (!/^sheet_/.test(edit.op || "")) return null;
  const wb = openWorkbook(doc, Y);
  if (edit.op === "sheet_init") {
    const meta = doc.getMap("meta");
    if (meta.get("initialized")) return { ok: true, already: true };
    wb.initialize(Array.isArray(edit.sheets) && edit.sheets.length ? edit.sheets : templateSheets(edit.template), edit.template || "sheet");
    meta.set("kind", "sheet");
    return { ok: true };
  }
  if (!wb.ready) return { error: "This document isn't a spreadsheet." };
  const pick = () => {
    const all = wb.sheets();
    if (!edit.sheet) return all[0];
    return wb.sheetByName(edit.sheet) || all.find((s) => s.id === edit.sheet) || null;
  };
  const missing = () => ({ error: `There's no sheet called “${edit.sheet}”. Sheets: ${wb.sheets().map((s) => s.name).join(", ")}.` });
  try {
    switch (edit.op) {
      case "sheet_cells": {
        const s = pick();
        if (!s) return missing();
        const changes = [];
        // { cells: [{ ref: "B2", input, style, note }] }
        for (const c of Array.isArray(edit.cells) ? edit.cells : []) {
          const at = parseA1(String(c.ref || ""));
          if (!at) return { error: `“${c.ref}” isn't a cell address like B2.` };
          const ch = { r: at.r, c: at.c };
          if ("input" in c) ch.input = c.input === null ? "" : String(c.input);
          if (c.style && typeof c.style === "object") ch.style = c.style;
          if ("note" in c) ch.note = c.note;
          changes.push(ch);
        }
        // { start: "A1", values: [[…], […]] }: a block of rows
        if (Array.isArray(edit.values)) {
          const at = parseA1(String(edit.start || "A1"));
          if (!at) return { error: `“${edit.start}” isn't a cell address like A1.` };
          edit.values.forEach((rowValues, i) => (Array.isArray(rowValues) ? rowValues : [rowValues]).forEach((v, j) => {
            changes.push({ r: at.r + i, c: at.c + j, input: v === null || v === undefined ? "" : String(v) });
          }));
        }
        if (changes.length > MAX_CELLS) return { error: `That's ${changes.length} cells; write at most ${MAX_CELLS} at a time.` };
        wb.setCells(s.id, changes);
        return { ok: true, sheet: s.name, cells: changes.length };
      }
      case "sheet_clear": {
        const s = pick();
        if (!s) return missing();
        const rg = parseRange(String(edit.range || ""));
        if (!rg) return { error: "Give a range like A1:D20." };
        const changes = [];
        for (const { r, c } of wb.entries(s.id)) if (r >= rg.r1 && r <= rg.r2 && c >= rg.c1 && c <= rg.c2) changes.push({ r, c, input: "", ...(edit.formats ? { style: null } : {}) });
        wb.setCells(s.id, changes);
        return { ok: true, cleared: changes.length };
      }
      case "sheet_add": {
        const id = wb.addSheet(edit.name, { data: edit.data && typeof edit.data === "object" ? edit.data : undefined });
        return { ok: true, sheet: wb.sheet(id).get("name") };
      }
      case "sheet_rename": {
        const s = pick();
        if (!s) return missing();
        wb.renameSheet(s.id, edit.name);
        return { ok: true, sheet: wb.sheet(s.id).get("name") };
      }
      case "sheet_delete": {
        const s = pick();
        if (!s) return missing();
        wb.deleteSheet(s.id);
        return { ok: true };
      }
      case "sheet_rows": {
        const s = pick();
        if (!s) return missing();
        const axis = edit.axis === "col" ? "col" : "row";
        const at = Math.max(0, Number(edit.at) | 0), count = Math.max(1, Math.min(1000, Number(edit.count) | 0 || 1));
        if (edit.action === "delete") wb.remove(s.id, axis, at, count); else wb.insert(s.id, axis, at, count);
        return { ok: true };
      }
      case "sheet_chart": {
        const s = pick();
        if (!s) return missing();
        const ch = edit.chart || {};
        if (!ch.range || !String(ch.range).split(",").every((part) => parseRange(part.trim()))) return { error: "Give the chart's data as a range like A1:C10." };
        const id = wb.putItem(s.id, "charts", {
          type: ch.type || "column", range: String(ch.range), title: ch.title ? String(ch.title).slice(0, 120) : "",
          anchor: ch.anchor || { r: 1, c: Math.max(1, wb.extent(s.id).cols + 1), dx: 0, dy: 0 },
          w: Math.max(240, Math.min(1200, Number(ch.w) || 480)), h: Math.max(180, Math.min(900, Number(ch.h) || 300)),
          headers: ch.headers !== false, seriesIn: ch.seriesIn === "rows" ? "rows" : "cols", legend: ch.legend !== false,
          ...(ch.stacked ? { stacked: true } : {}), ...(ch.horizontal ? { horizontal: true } : {}), ...(ch.id ? { id: ch.id } : {}),
        });
        return { ok: true, chart: id };
      }
      case "sheet_format": {
        const s = pick();
        if (!s) return missing();
        const rg = parseRange(String(edit.range || ""));
        if (!rg) return { error: "Give a range like A1:D20." };
        const changes = [];
        const rows = Math.min(rg.r2, rg.r1 + 2000), cols = Math.min(rg.c2, rg.c1 + 200);
        for (let r = rg.r1; r <= rows; r++) for (let c = rg.c1; c <= cols; c++) changes.push({ r, c, style: edit.style || null });
        wb.setCells(s.id, changes);
        if (edit.width) wb.setDim(s.id, "col", Array.from({ length: cols - rg.c1 + 1 }, (_, i) => rg.c1 + i), { w: Math.max(20, Math.min(800, Number(edit.width))) });
        return { ok: true };
      }
      default:
        return { error: `Unknown spreadsheet edit “${edit.op}”.` };
    }
  } catch (e) {
    return { error: e.message || "That edit couldn't be made." };
  }
}
