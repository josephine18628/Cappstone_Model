// Rewriting the cell references inside formulas, the way Excel does when you:
//  - fill or paste a formula elsewhere: relative parts move, $-anchored parts stay (moveFormula)
//  - insert rows or columns: references at or after the insertion move with their data (insertInFormula)
//  - delete rows or columns: references into them become #REF!, ranges shrink (deleteInFormula)
//  - rename a sheet: references to it follow (renameInFormula)
// Text inside "quotes" is never touched, and function names (LOG10, ATAN2) are never mistaken for cells.
import { colIndex, colName, quoteSheet, MAX_ROWS, MAX_COLS } from "./address.js";

const SHEET = String.raw`(?:'(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!`;
const CELL = String.raw`\$?[A-Za-z]{1,3}\$?\d{1,7}`;
const REF = new RegExp(
  String.raw`(?<![A-Za-z0-9_.$'"])(${SHEET})?(${CELL}(?::${CELL})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d{1,7}:\$?\d{1,7})(?![A-Za-z0-9_(!])`,
  "g",
);

function parsePart(text) {
  const m = /^(\$?)([A-Za-z]{1,3})?(\$?)(\d{1,7})?$/.exec(text);
  if (!m) return null;
  return {
    colAbs: m[1] === "$" && Boolean(m[2]), col: m[2] ? colIndex(m[2]) : null,
    rowAbs: m[2] ? m[3] === "$" : m[1] === "$", row: m[4] ? Number(m[4]) - 1 : null,
  };
}
function partText(p) {
  return `${p.col !== null ? (p.colAbs ? "$" : "") + colName(p.col) : ""}${p.row !== null ? (p.rowAbs ? "$" : "") + (p.row + 1) : ""}`;
}
const unquote = (s) => (s && /^'.*'$/.test(s) ? s.slice(1, -1).replace(/''/g, "'") : s);

// Calls fn(ref) for every reference outside string literals; fn returns the new text, or undefined to keep it.
// ref: { sheet (name or null), parts: [{ col, colAbs, row, rowAbs }, …] (1 or 2), text }
export function mapRefs(formula, fn) {
  const s = String(formula);
  let out = "";
  let i = 0;
  // Walk the formula, skipping "string literals"
  const segments = [];
  while (i < s.length) {
    if (s[i] === '"') {
      let j = i + 1;
      while (j < s.length) {
        if (s[j] === '"' && s[j + 1] === '"') j += 2;
        else if (s[j] === '"') break;
        else j++;
      }
      segments.push({ text: s.slice(i, j + 1), code: false });
      i = j + 1;
    } else {
      const j = s.indexOf('"', i);
      const end = j === -1 ? s.length : j;
      segments.push({ text: s.slice(i, end), code: true });
      i = end;
    }
  }
  for (const seg of segments) {
    if (!seg.code) { out += seg.text; continue; }
    out += seg.text.replace(REF, (match, sheetPart, body) => {
      const parts = body.split(":").map(parsePart);
      if (parts.some((p) => !p)) return match;
      const sheet = sheetPart ? unquote(sheetPart.slice(0, -1)) : null;
      const res = fn({ sheet, parts, text: match });
      return res === undefined ? match : res;
    });
  }
  return out;
}

const render = (sheet, parts) => `${sheet ? quoteSheet(sheet) + "!" : ""}${parts.map(partText).join(":")}`;

// Copy/fill: move relative parts by (dr, dc); anything pushed off the sheet becomes #REF!
export function moveFormula(formula, dr, dc) {
  if (!dr && !dc) return formula;
  return mapRefs(formula, ({ sheet, parts }) => {
    const moved = parts.map((p) => ({
      ...p,
      row: p.row === null || p.rowAbs ? p.row : p.row + dr,
      col: p.col === null || p.colAbs ? p.col : p.col + dc,
    }));
    if (moved.some((p) => (p.row !== null && (p.row < 0 || p.row >= MAX_ROWS)) || (p.col !== null && (p.col < 0 || p.col >= MAX_COLS)))) return "#REF!";
    return render(sheet, moved);
  });
}

// axis: "row" | "col"; the formula lives on formulaSheet; the change happens on targetSheet
// Sheet names match without regard to case, as in Excel ('budget'!A1 is Budget!A1)
const sameSheet = (a, b) => String(a || "").toLowerCase() === String(b || "").toLowerCase();
function touches(ref, formulaSheet, targetSheet) {
  return sameSheet(ref.sheet || formulaSheet, targetSheet);
}

export function insertInFormula(formula, { formulaSheet, targetSheet, axis, at, count }) {
  const k = axis === "row" ? "row" : "col";
  return mapRefs(formula, (ref) => {
    if (!touches(ref, formulaSheet, targetSheet)) return undefined;
    const [a, b] = ref.parts;
    if (a[k] === null) return undefined; // whole rows/columns on the other axis
    const parts = ref.parts.map((p) => ({ ...p }));
    if (!b) {
      if (parts[0][k] >= at) parts[0][k] += count;
    } else {
      // A range grows when the insertion is inside it, and moves when it's before it
      if (parts[0][k] >= at) parts[0][k] += count;
      if (parts[1][k] >= at) parts[1][k] += count;
    }
    return render(ref.sheet, parts);
  });
}

export function deleteInFormula(formula, { formulaSheet, targetSheet, axis, at, count }) {
  const k = axis === "row" ? "row" : "col";
  const end = at + count - 1;
  return mapRefs(formula, (ref) => {
    if (!touches(ref, formulaSheet, targetSheet)) return undefined;
    const parts = ref.parts.map((p) => ({ ...p }));
    if (parts[0][k] === null) return undefined;
    if (parts.length === 1) {
      const v = parts[0][k];
      if (v >= at && v <= end) return "#REF!";
      if (v > end) parts[0][k] -= count;
      return render(ref.sheet, parts);
    }
    let [lo, hi] = [parts[0][k], parts[1][k]];
    if (lo >= at && hi <= end) return "#REF!"; // the whole range was deleted
    // Shrink by the deleted rows that fall inside, shift by those before
    const before = Math.max(0, Math.min(end, lo - 1) - at + 1);
    const inside = Math.max(0, Math.min(end, hi) - Math.max(at, lo) + 1);
    lo = lo - before;
    hi = hi - before - inside;
    parts[0][k] = lo;
    parts[1][k] = Math.max(lo, hi);
    return render(ref.sheet, parts);
  });
}

export function renameInFormula(formula, from, to) {
  return mapRefs(formula, (ref) => (ref.sheet && sameSheet(ref.sheet, from) ? render(to, ref.parts) : undefined));
}

// References written with a sheet's name in another case ('sheet1'!b2) get the sheet's real name, and the
// cell part in capitals: sheetName(name) gives the real name, or null for a sheet that doesn't exist
export function canonicalSheets(formula, sheetName) {
  return mapRefs(formula, (ref) => {
    if (!ref.sheet) return undefined;
    const real = sheetName(ref.sheet);
    return real ? render(real, ref.parts) : undefined;
  });
}

// Cells and ranges a formula refers to (for highlighting them while editing)
export function refsIn(formula) {
  const out = [];
  mapRefs(formula, (ref) => { out.push(ref); return undefined; });
  return out;
}
