// The workbook as a shared Yjs document, used by the editor (live, collaborative) and by the server (agents).
//
// ydoc.getMap("workbook")
//   order:  Y.Array<sheetId>                       sheet tab order
//   sheets: Y.Map<sheetId, Y.Map>                  one per sheet:
//     name, color, hidden
//     cells:  Y.Map<"r:c", string>                 what was typed ("=SUM(A1:A3)", "12", "hello")
//     styles: Y.Map<"r:c", object>                 formatting (kept apart, so typing and formatting merge)
//     notes:  Y.Map<"r:c", string>
//     cols:   Y.Map<c, { w?, hidden? }>            rows: Y.Map<r, { h?, hidden? }>
//     merges: Y.Map<"r:c", { r2, c2 }>             keyed by the top-left cell
//     freeze: { rows, cols }                       charts: Y.Map<id, chart>   rules: Y.Map<id, rule>
//     validation: Y.Map<id, { range, list }>       filter: { range, hide: { [col]: [values] } } | null
// ydoc.getMap("meta"): initialized, template
//
// Structural edits (insert/delete rows and columns, rename/delete sheets) rewrite formulas on every sheet.
import { key, unkey, parseRange, formatRange } from "./address.js";
import { insertInFormula, deleteInFormula, renameInFormula, mapRefs } from "./refs.js";

export const DEFAULT_COL_WIDTH = 100;
export const DEFAULT_ROW_HEIGHT = 24;
export const STYLE_KEYS = ["b", "i", "u", "s", "fc", "bg", "ff", "fs", "ha", "va", "wrap", "nf", "bd", "indent"];

const uid = () => Math.random().toString(36).slice(2, 10);

export function openWorkbook(ydoc, Y) {
  const root = ydoc.getMap("workbook");
  const meta = ydoc.getMap("meta");
  const order = () => {
    let o = root.get("order");
    if (!o) { o = new Y.Array(); root.set("order", o); }
    return o;
  };
  const sheetsMap = () => {
    let s = root.get("sheets");
    if (!s) { s = new Y.Map(); root.set("sheets", s); }
    return s;
  };
  const sub = (sheet, name) => {
    let m = sheet.get(name);
    if (!m) { m = new Y.Map(); sheet.set(name, m); }
    return m;
  };
  const tx = (fn, origin) => {
    let out;
    ydoc.transact(() => { out = fn(); }, origin);
    return out;
  };

  const wb = {
    ydoc, root, meta, Y,
    get ready() { return Boolean(root.get("order") && root.get("order").length); },

    // ---------- sheets ----------
    sheets() {
      const s = root.get("sheets");
      const o = root.get("order");
      if (!s || !o) return [];
      return o.toArray().filter((id) => s.has(id)).map((id) => {
        const m = s.get(id);
        return { id, name: m.get("name"), color: m.get("color") || null, hidden: Boolean(m.get("hidden")) };
      });
    },
    sheet(id) { const s = root.get("sheets"); return s ? s.get(id) : null; },
    sheetByName(name) {
      const lower = String(name).toLowerCase();
      return wb.sheets().find((s) => s.name.toLowerCase() === lower) || null;
    },
    uniqueName(base) {
      const names = new Set(wb.sheets().map((s) => s.name.toLowerCase()));
      if (!names.has(base.toLowerCase())) return base;
      for (let i = 2; ; i++) if (!names.has(`${base} ${i}`.toLowerCase())) return `${base} ${i}`;
    },
    addSheet(name, { at, origin, data } = {}) {
      return tx(() => {
        const id = "s" + uid();
        const m = new Y.Map();
        m.set("name", wb.uniqueName(cleanSheetName(name || `Sheet${wb.sheets().length + 1}`)));
        for (const k of ["cells", "styles", "notes", "cols", "rows", "merges", "charts", "rules", "validation"]) m.set(k, new Y.Map());
        sheetsMap().set(id, m);
        const o = order();
        o.insert(at === undefined ? o.length : Math.max(0, Math.min(at, o.length)), [id]);
        if (data) wb.loadSheet(id, data);
        return id;
      }, origin);
    },
    renameSheet(id, name, origin) {
      const clean = cleanSheetName(name);
      const m = wb.sheet(id);
      if (!m || !clean) return false;
      const old = m.get("name");
      if (old === clean) return true;
      if (wb.sheets().some((s) => s.id !== id && s.name.toLowerCase() === clean.toLowerCase())) throw new Error(`There's already a sheet called “${clean}”.`);
      tx(() => {
        m.set("name", clean);
        // Formulas on every sheet that refer to the old name follow it
        wb.rewriteFormulas((f) => renameInFormula(f, old, clean));
        for (const s of wb.sheets()) for (const [cid, ch] of wb.sheet(s.id).get("charts") || []) {
          const rg = parseRange(ch.range || "");
          if (rg && rg.sheet && rg.sheet.toLowerCase() === old.toLowerCase()) wb.sheet(s.id).get("charts").set(cid, { ...ch, range: formatRange({ ...rg, sheet: clean }) });
        }
      }, origin);
      return true;
    },
    deleteSheet(id, origin) {
      if (wb.sheets().length <= 1) throw new Error("A workbook needs at least one sheet.");
      const m = wb.sheet(id);
      const name = m.get("name");
      tx(() => {
        const o = order();
        const i = o.toArray().indexOf(id);
        if (i > -1) o.delete(i, 1);
        sheetsMap().delete(id);
        // References to the deleted sheet become #REF!, as in Excel
        wb.rewriteFormulas((f) => mapRefs(f, (ref) => (ref.sheet && ref.sheet.toLowerCase() === name.toLowerCase() ? "#REF!" : undefined)));
      }, origin);
    },
    duplicateSheet(id, origin) {
      const m = wb.sheet(id);
      const data = wb.dumpSheet(id);
      const at = order().toArray().indexOf(id) + 1;
      return wb.addSheet(`${m.get("name")} (copy)`, { at, origin, data });
    },
    moveSheet(id, to, origin) {
      tx(() => {
        const o = order();
        const i = o.toArray().indexOf(id);
        if (i === -1) return;
        o.delete(i, 1);
        o.insert(Math.max(0, Math.min(to, o.length)), [id]);
      }, origin);
    },
    setSheetProp(id, prop, value, origin) {
      tx(() => { const m = wb.sheet(id); if (value === null || value === undefined) m.delete(prop); else m.set(prop, value); }, origin);
    },

    // ---------- cells ----------
    input(id, r, c) { const m = wb.sheet(id); return m ? m.get("cells")?.get(key(r, c)) : undefined; },
    style(id, r, c) { const m = wb.sheet(id); return m ? m.get("styles")?.get(key(r, c)) : undefined; },
    note(id, r, c) { const m = wb.sheet(id); return m ? m.get("notes")?.get(key(r, c)) : undefined; },
    // changes: [{ r, c, input?, style?, note? }]; input "" / null clears; style: object merged, or null to clear
    setCells(id, changes, origin) {
      const m = wb.sheet(id);
      if (!m) return;
      tx(() => {
        const cells = sub(m, "cells"), styles = sub(m, "styles"), notes = sub(m, "notes");
        for (const ch of changes) {
          const k = key(ch.r, ch.c);
          if ("input" in ch) {
            if (ch.input === "" || ch.input === null || ch.input === undefined) cells.delete(k);
            else if (cells.get(k) !== String(ch.input)) cells.set(k, String(ch.input));
          }
          if ("style" in ch) {
            if (ch.style === null) styles.delete(k);
            else {
              const next = { ...(ch.replaceStyle ? {} : styles.get(k) || {}), ...ch.style };
              for (const s of Object.keys(next)) if (next[s] === null || next[s] === undefined || next[s] === false || next[s] === "") delete next[s];
              if (Object.keys(next).length) styles.set(k, next); else styles.delete(k);
            }
          }
          if ("note" in ch) {
            if (ch.note) notes.set(k, String(ch.note).slice(0, 2000)); else notes.delete(k);
          }
        }
      }, origin);
    },
    // Every non-empty cell on a sheet: [{ r, c, input }]
    entries(id) {
      const m = wb.sheet(id);
      if (!m || !m.get("cells")) return [];
      const out = [];
      m.get("cells").forEach((v, k) => { const { r, c } = unkey(k); out.push({ r, c, input: v }); });
      return out;
    },
    // How far the sheet's content reaches (cells, styles, merges and charts' data)
    extent(id) {
      const m = wb.sheet(id);
      let rows = 0, cols = 0;
      if (!m) return { rows, cols };
      for (const name of ["cells", "styles"]) m.get(name)?.forEach((_, k) => { const { r, c } = unkey(k); if (r + 1 > rows) rows = r + 1; if (c + 1 > cols) cols = c + 1; });
      m.get("merges")?.forEach((v, k) => { rows = Math.max(rows, v.r2 + 1); cols = Math.max(cols, v.c2 + 1); });
      return { rows, cols };
    },

    // ---------- rows and columns ----------
    colWidth(id, c) { const v = wb.sheet(id)?.get("cols")?.get(String(c)); return v && v.hidden ? 0 : (v && v.w) || DEFAULT_COL_WIDTH; },
    rowHeight(id, r) { const v = wb.sheet(id)?.get("rows")?.get(String(r)); return v && v.hidden ? 0 : (v && v.h) || DEFAULT_ROW_HEIGHT; },
    colInfo(id, c) { return wb.sheet(id)?.get("cols")?.get(String(c)) || null; },
    rowInfo(id, r) { return wb.sheet(id)?.get("rows")?.get(String(r)) || null; },
    setDim(id, axis, indexes, patch, origin) {
      const m = wb.sheet(id);
      tx(() => {
        const map = sub(m, axis === "row" ? "rows" : "cols");
        for (const i of indexes) {
          const next = { ...(map.get(String(i)) || {}), ...patch };
          for (const p of Object.keys(next)) if (next[p] === null || next[p] === undefined || next[p] === false) delete next[p];
          if (Object.keys(next).length) map.set(String(i), next); else map.delete(String(i));
        }
      }, origin);
    },
    // Insert or delete rows/columns: cells, styles, notes, sizes, merges, charts, rules and formulas all follow
    insert(id, axis, at, count, origin) { structural(id, axis, at, count, origin); },
    remove(id, axis, at, count, origin) { structural(id, axis, at, -count, origin); },

    // ---------- merges ----------
    merges(id) {
      const out = [];
      wb.sheet(id)?.get("merges")?.forEach((v, k) => { const { r, c } = unkey(k); out.push({ r1: r, c1: c, r2: v.r2, c2: v.c2 }); });
      return out;
    },
    mergeAt(id, r, c) { return wb.merges(id).find((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2) || null; },
    merge(id, rg, origin) {
      if (rg.r1 === rg.r2 && rg.c1 === rg.c2) return;
      tx(() => {
        const merges = sub(wb.sheet(id), "merges");
        for (const m of wb.merges(id)) if (!(m.r2 < rg.r1 || m.r1 > rg.r2 || m.c2 < rg.c1 || m.c1 > rg.c2)) merges.delete(key(m.r1, m.c1));
        merges.set(key(rg.r1, rg.c1), { r2: rg.r2, c2: rg.c2 });
        // Like Excel: only the top-left value is kept
        const cleared = [];
        for (let r = rg.r1; r <= rg.r2; r++) for (let c = rg.c1; c <= rg.c2; c++) if ((r !== rg.r1 || c !== rg.c1) && wb.input(id, r, c) !== undefined) cleared.push({ r, c, input: "" });
        if (cleared.length) wb.setCells(id, cleared);
      }, origin);
    },
    unmerge(id, rg, origin) {
      tx(() => { const merges = sub(wb.sheet(id), "merges"); for (const m of wb.merges(id)) if (!(m.r2 < rg.r1 || m.r1 > rg.r2 || m.c2 < rg.c1 || m.c1 > rg.c2)) merges.delete(key(m.r1, m.c1)); }, origin);
    },

    // ---------- freeze, charts, rules, validation, filter ----------
    freeze(id) { return wb.sheet(id)?.get("freeze") || { rows: 0, cols: 0 }; },
    setFreeze(id, rows, cols, origin) { tx(() => wb.sheet(id).set("freeze", { rows: Math.max(0, rows | 0), cols: Math.max(0, cols | 0) }), origin); },
    items(id, kind) {
      const out = [];
      wb.sheet(id)?.get(kind)?.forEach((v, k) => out.push({ id: k, ...v }));
      return out.sort((a, b) => (a.order || 0) - (b.order || 0));
    },
    putItem(id, kind, item, origin) {
      const itemId = item.id || uid();
      const { id: _drop, ...rest } = item;
      tx(() => sub(wb.sheet(id), kind).set(itemId, { order: Date.now(), ...rest }), origin);
      return itemId;
    },
    deleteItem(id, kind, itemId, origin) { tx(() => wb.sheet(id)?.get(kind)?.delete(itemId), origin); },
    filter(id) { return wb.sheet(id)?.get("filter") || null; },
    setFilter(id, filter, origin) { tx(() => { const m = wb.sheet(id); if (filter) m.set("filter", filter); else m.delete("filter"); }, origin); },

    // ---------- formulas across the workbook ----------
    rewriteFormulas(fn, onlySheet) {
      for (const s of wb.sheets()) {
        if (onlySheet && s.id !== onlySheet) continue;
        const cells = wb.sheet(s.id).get("cells");
        if (!cells) continue;
        const updates = [];
        cells.forEach((v, k) => {
          if (typeof v === "string" && v[0] === "=") {
            const next = "=" + fn(v.slice(1), s);
            if (next !== v) updates.push([k, next]);
          }
        });
        for (const [k, v] of updates) cells.set(k, v);
      }
    },

    // ---------- whole sheets as plain data (templates, import, duplicate, agents) ----------
    dumpSheet(id) {
      const m = wb.sheet(id);
      const plain = (name) => { const o = {}; m.get(name)?.forEach((v, k) => { o[k] = v; }); return o; };
      return {
        name: m.get("name"), color: m.get("color") || null,
        cells: plain("cells"), styles: plain("styles"), notes: plain("notes"), cols: plain("cols"), rows: plain("rows"),
        merges: plain("merges"), freeze: m.get("freeze") || null,
        charts: wb.items(id, "charts"), rules: wb.items(id, "rules"), validation: wb.items(id, "validation"),
        filter: m.get("filter") || null,
      };
    },
    loadSheet(id, data) {
      const m = wb.sheet(id);
      const fill = (name, obj) => { const map = sub(m, name); for (const [k, v] of Object.entries(obj || {})) map.set(k, v); };
      fill("cells", data.cells); fill("styles", data.styles); fill("notes", data.notes); fill("cols", data.cols); fill("rows", data.rows); fill("merges", data.merges);
      if (data.freeze) m.set("freeze", data.freeze);
      if (data.filter) m.set("filter", data.filter);
      if (data.color) m.set("color", data.color);
      for (const kind of ["charts", "rules", "validation"]) for (const item of data[kind] || []) sub(m, kind).set(item.id || uid(), (({ id: _x, ...rest }) => rest)(item));
    },
    // Start a new workbook from sheets of plain data (a template, an imported file)
    initialize(sheets, template, origin) {
      tx(() => {
        if (meta.get("initialized")) return;
        for (const s of sheets.length ? sheets : [{ name: "Sheet1" }]) wb.addSheet(s.name, { data: s });
        meta.set("initialized", true);
        if (template) meta.set("template", template);
      }, origin);
    },
    replaceAll(sheets, origin) {
      tx(() => {
        for (const s of wb.sheets()) sheetsMap().delete(s.id);
        const o = order();
        if (o.length) o.delete(0, o.length);
        for (const s of sheets) wb.addSheet(s.name, { data: s });
      }, origin);
    },
  };

  // Insert (count > 0) or delete (count < 0) rows or columns at `at`
  function structural(id, axis, at, count, origin) {
    const m = wb.sheet(id);
    const name = m.get("name");
    const isRow = axis === "row";
    const del = count < 0;
    const n = Math.abs(count);
    const moveKey = (r, c) => {
      const v = isRow ? r : c;
      if (del && v >= at && v < at + n) return null;
      const nv = v >= at ? (del ? v - n : v + n) : v;
      return isRow ? [nv, c] : [r, nv];
    };
    tx(() => {
      for (const mapName of ["cells", "styles", "notes"]) {
        const map = m.get(mapName);
        if (!map) continue;
        const moves = [];
        map.forEach((v, k) => {
          const { r, c } = unkey(k);
          const to = moveKey(r, c);
          if (!to) moves.push([k, null, v]);
          else if (to[0] !== r || to[1] !== c) moves.push([k, key(to[0], to[1]), v]);
        });
        for (const [k] of moves) map.delete(k);
        for (const [, k2, v] of moves) if (k2) map.set(k2, v);
      }
      // Sizes
      const dims = m.get(isRow ? "rows" : "cols");
      if (dims) {
        const moves = [];
        dims.forEach((v, k) => {
          const i = Number(k);
          if (i < at) return;
          if (del && i < at + n) moves.push([k, null, v]);
          else moves.push([k, String(del ? i - n : i + n), v]);
        });
        for (const [k] of moves) dims.delete(k);
        for (const [, k2, v] of moves) if (k2) dims.set(k2, v);
      }
      // Merges shift, grow, shrink or disappear
      const merges = m.get("merges");
      if (merges) {
        const all = wb.merges(id);
        merges.forEach((_, k) => merges.delete(k));
        for (const mg of all) {
          const next = shiftRange(mg, isRow, at, count);
          if (next && (next.r1 !== next.r2 || next.c1 !== next.c2)) merges.set(key(next.r1, next.c1), { r2: next.r2, c2: next.c2 });
        }
      }
      // Freeze panes
      const fr = m.get("freeze");
      if (fr) {
        const k2 = isRow ? "rows" : "cols";
        if (fr[k2] > at) m.set("freeze", { ...fr, [k2]: Math.max(at, fr[k2] + count) });
      }
      // Ranges inside charts, rules, validation and the filter (on every sheet: charts can plot other sheets)
      const fix = (text, ownerSheet) => {
        const rg = parseRange(text || "");
        if (!rg || (rg.sheet || ownerSheet) !== name) return text;
        const next = shiftRange(rg, isRow, at, count);
        return next ? formatRange({ ...next, ...(rg.sheet ? { sheet: rg.sheet } : {}) }) : null;
      };
      for (const s of wb.sheets()) {
        const sm = wb.sheet(s.id);
        for (const kind of ["charts", "rules", "validation"]) {
          const items = sm.get(kind);
          if (!items) continue;
          const updates = [];
          items.forEach((v, k) => {
            const range = fix(v.range, s.name);
            let anchor = v.anchor;
            if (kind === "charts" && s.id === id && anchor) {
              const a = anchor[isRow ? "r" : "c"];
              if (a >= at) anchor = { ...anchor, [isRow ? "r" : "c"]: del ? Math.max(at, a - n) : a + n };
            }
            if (range === null && kind !== "charts") updates.push([k, null]);
            else if (range !== v.range || anchor !== v.anchor) updates.push([k, { ...v, range: range || v.range, anchor }]);
          });
          for (const [k, v] of updates) (v ? items.set(k, v) : items.delete(k));
        }
      }
      const filter = m.get("filter");
      if (filter) {
        const range = fix(filter.range, name);
        if (!range) m.delete("filter");
        else {
          let hide = filter.hide || {};
          if (!isRow) {
            const next = {};
            for (const [c, vals] of Object.entries(hide)) {
              const ci = Number(c);
              if (del && ci >= at && ci < at + n) continue;
              next[ci >= at ? (del ? ci - n : ci + n) : ci] = vals;
            }
            hide = next;
          }
          m.set("filter", { ...filter, range, hide });
        }
      }
      // Formulas everywhere
      const change = { targetSheet: name, axis, at, count: n };
      wb.rewriteFormulas((f, s) => (del ? deleteInFormula(f, { ...change, formulaSheet: s.name }) : insertInFormula(f, { ...change, formulaSheet: s.name })));
    }, origin);
  }

  return wb;
}

// A range after inserting (count > 0) or deleting (count < 0) rows/columns; null if it was deleted entirely
export function shiftRange(rg, isRow, at, count) {
  const [lo, hi] = isRow ? ["r1", "r2"] : ["c1", "c2"];
  const out = { ...rg };
  if (count > 0) {
    if (out[lo] >= at) out[lo] += count;
    if (out[hi] >= at) out[hi] += count;
    return out;
  }
  const n = -count, end = at + n - 1;
  if (out[lo] >= at && out[hi] <= end) return null;
  const before = Math.max(0, Math.min(end, out[lo] - 1) - at + 1);
  const inside = Math.max(0, Math.min(end, out[hi]) - Math.max(at, out[lo]) + 1);
  out[lo] -= before;
  out[hi] = Math.max(out[lo], out[hi] - before - inside);
  return out;
}

export function cleanSheetName(name) {
  // Excel's rules: up to 31 characters, none of : \ / ? * [ ], not starting or ending with '
  return String(name || "").replace(/[:\\/?*[\]]/g, " ").replace(/^'+|'+$/g, "").replace(/\s+/g, " ").trim().slice(0, 31);
}
