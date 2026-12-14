// Cell addresses. Rows and columns are 0-based inside Kowari ({ r: 0, c: 0 } is A1); A1 strings are what people
// and formulas use. Sheets have a stable id and a name; formulas refer to sheets by name ('Q1 Sales'!A1).

export const MAX_ROWS = 100000;
export const MAX_COLS = 702; // A … ZZ

export function colName(c) {
  let s = "";
  let n = c + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function colIndex(name) {
  let n = 0;
  for (const ch of String(name).toUpperCase()) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) return -1;
    n = n * 26 + (code - 64);
  }
  return n - 1;
}

export const a1 = (r, c) => `${colName(c)}${r + 1}`;
export const key = (r, c) => `${r}:${c}`;
export function unkey(k) {
  const i = k.indexOf(":");
  return { r: Number(k.slice(0, i)), c: Number(k.slice(i + 1)) };
}

// "B3" → { r: 2, c: 1 }; "$B$3" works too; null if it isn't a cell
export function parseA1(text) {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(String(text).trim());
  if (!m) return null;
  const c = colIndex(m[1]);
  const r = Number(m[2]) - 1;
  if (c < 0 || c >= MAX_COLS || r < 0 || r >= MAX_ROWS) return null;
  return { r, c };
}

// Quote a sheet name for a formula when it needs it: Sheet1 → Sheet1, Q1 Sales → 'Q1 Sales', Bob's → 'Bob''s'
export function quoteSheet(name) {
  return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) && !parseA1(name) ? name : `'${String(name).replace(/'/g, "''")}'`;
}

// "A1:C5", "'Q1 Sales'!B2:B9", "C3", "A:A", "2:4" → { sheet?, r1, c1, r2, c2 } (normalised so r1 ≤ r2, c1 ≤ c2)
export function parseRange(text, maxRows = MAX_ROWS, maxCols = MAX_COLS) {
  let s = String(text || "").trim();
  let sheet;
  const bang = s.lastIndexOf("!");
  if (bang > 0) {
    sheet = s.slice(0, bang);
    if (/^'.*'$/.test(sheet)) sheet = sheet.slice(1, -1).replace(/''/g, "'");
    s = s.slice(bang + 1);
  }
  const [a, b = a] = s.split(":");
  let r1, c1, r2, c2;
  if (/^\$?[A-Za-z]{1,3}$/.test(a) && /^\$?[A-Za-z]{1,3}$/.test(b)) {
    c1 = colIndex(a.replace("$", "")); c2 = colIndex(b.replace("$", "")); r1 = 0; r2 = maxRows - 1;
  } else if (/^\$?\d+$/.test(a) && /^\$?\d+$/.test(b)) {
    r1 = Number(a.replace("$", "")) - 1; r2 = Number(b.replace("$", "")) - 1; c1 = 0; c2 = maxCols - 1;
  } else {
    const p = parseA1(a);
    const q = parseA1(b);
    if (!p || !q) return null;
    r1 = p.r; c1 = p.c; r2 = q.r; c2 = q.c;
  }
  if ([r1, c1, r2, c2].some((n) => !Number.isFinite(n) || n < 0)) return null;
  return { ...(sheet ? { sheet } : {}), r1: Math.min(r1, r2), c1: Math.min(c1, c2), r2: Math.max(r1, r2), c2: Math.max(c1, c2) };
}

export function formatRange({ sheet, r1, c1, r2, c2 }) {
  const body = r1 === r2 && c1 === c2 ? a1(r1, c1) : `${a1(r1, c1)}:${a1(r2, c2)}`;
  return sheet ? `${quoteSheet(sheet)}!${body}` : body;
}

export const inRange = (rg, r, c) => r >= rg.r1 && r <= rg.r2 && c >= rg.c1 && c <= rg.c2;
export const rangeSize = (rg) => (rg.r2 - rg.r1 + 1) * (rg.c2 - rg.c1 + 1);
