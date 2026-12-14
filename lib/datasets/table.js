// Turns a spreadsheet saved as CSV into a clean table that can be charted. Government CSVs are often laid out
// for printing: a title and notes above the data, headers over two or three rows ("2011" then "Proj."), blank
// rows, dozens of empty trailing columns, and numbers like " 21,293.74 ", "30.25%" or "(1,200)".
//   tableFromCsv(text) -> { title, notes, columns: [{ name, numeric }], rows: [[cell…]], shape } | null
// Cells in numeric columns are numbers (or null); others are strings. shape is how to chart it:
//   "years-across": the header is years, each row is a series over them (line chart per row)
//   "years-down":   the first column is years, each numeric column is a series (line chart per column)
//   "categories":   a label column and numeric columns (bar chart per column)

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// " 21,293.74 " → 21293.74; "30.25%" → 30.25; "(1,200)" → -1200; "-", "n/a", "" → null; text → undefined
export function toNumber(raw) {
  let s = String(raw ?? "").trim();
  if (!s || /^[-–—.]+$|^(n\/?a|na|nil|\.\.|…|x)$/i.test(s)) return null;
  const negative = /^\(.*\)$/.test(s);
  s = s.replace(/^\(|\)$/g, "").replace(/^(gh¢|ghc|gh₵|¢|₵|\$|us\$)\s*/i, "").replace(/%$/, "").replace(/,/g, "").replace(/\s+/g, "");
  if (!/^[-+]?\d*\.?\d+(e[-+]?\d+)?$/i.test(s)) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? (negative ? -n : n) : undefined;
}

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const isYear = (v) => /^(19|20)\d\d([/-]\d{2,4})?$/.test(clean(v).replace(/\*$/, ""));
// The year in a column name: "2008", "2011 Proj.", "(GH¢ Millions) 2006", "2017 Budget"
const yearIn = (v) => { const m = clean(v).match(/(?:^|\D)((?:19|20)\d\d)(?!\d)/); return m ? Number(m[1]) : null; };

export function tableFromCsv(text, { maxRows = 400 } = {}) {
  const raw = parseCsv(String(text || "").replace(/^﻿/, "")).map((r) => r.map(clean));
  // Drop empty rows, then columns that are empty everywhere
  const rows = raw.filter((r) => r.some(Boolean));
  if (rows.length < 2) return null;
  const width = Math.max(...rows.map((r) => r.length));
  const used = Array.from({ length: width }, (_, c) => rows.some((r) => r[c]));
  const grid = rows.map((r) => used.map((u, c) => (u ? r[c] || "" : null)).filter((v) => v !== null));
  const cols = grid[0].length;
  if (cols < 2) return null;

  const numericCells = (r) => r.filter((v) => toNumber(v) !== undefined && toNumber(v) !== null).length;
  // The first data row: a label (or year) and at least one number, followed by more like it
  let first = grid.findIndex((r, i) => numericCells(r) >= 1 && r.filter(Boolean).length >= 2 && grid.slice(i + 1, i + 4).some((n) => numericCells(n) >= 1));
  if (first < 0) return null;
  let headerRows = [];
  for (let i = first - 1; i >= 0 && headerRows.length < 3; i--) {
    const filled = grid[i].filter(Boolean).length;
    if (filled >= 2 || (headerRows.length === 0 && filled >= 1 && !grid[i][0])) headerRows.unshift(i);
    else break;
  }
  // A years row sitting where the data starts is the header (e.g. ",2008,2009,2010")
  if (!headerRows.length && grid[first].slice(1).filter(Boolean).length >= 2 && grid[first].slice(1).filter(Boolean).every(isYear)) {
    headerRows = [first];
    first++;
    // …with a qualifier row under it ("Proj.", "Actual") that belongs to the header
    while (first < grid.length && headerRows.length < 3 && numericCells(grid[first]) === 0 && grid[first].slice(1).some(Boolean)) headerRows.push(first++);
  }
  const above = grid.slice(0, headerRows.length ? headerRows[0] : first).map((r) => r.filter(Boolean).join(" ")).filter(Boolean);
  const title = above[0] || "";
  const notes = above.slice(1, 4);

  // Header labels: join the header rows per column, carrying a label across blank cells to its right
  const names = Array.from({ length: cols }, (_, c) => headerRows.map((i) => grid[i][c]).filter(Boolean).join(" ").trim());
  // Data rows: stop at a long run of rows without numbers (another table or footnotes below)
  const body = [];
  let misses = 0;
  for (const r of grid.slice(first)) {
    if (numericCells(r) === 0) { if (++misses >= 3 && body.length) break; continue; }
    misses = 0;
    body.push(r);
    if (body.length >= maxRows) break;
  }
  // Header rows that look like data: no text at all, only years (",2006,2007,2008") or codes (",0,1,2,3")
  const headerLike = (r) => {
    if (r[0] && toNumber(r[0]) === undefined) return false; // a labelled row is data
    const nums = r.filter((v) => v && toNumber(v) !== undefined && toNumber(v) !== null);
    if (nums.length < 2) return false;
    if (nums.every(isYear)) return true;
    const n = nums.map(toNumber);
    return n.every((v, i) => Number.isInteger(v) && (i === 0 || v === n[i - 1] + 1));
  };
  while (body.length > 2 && headerLike(body[0])) {
    const r = body.shift();
    r.forEach((v, c) => { if (v) names[c] = names[c] ? `${names[c]} ${v}` : v; });
  }
  if (body.length < 2) return null;

  // Numeric columns: most filled cells are numbers. The label column is the first that isn't.
  const numeric = Array.from({ length: cols }, (_, c) => {
    const filled = body.map((r) => r[c]).filter(Boolean);
    return filled.length > 0 && filled.filter((v) => toNumber(v) !== undefined).length / filled.length >= 0.7;
  });
  let label = numeric.findIndex((n) => !n);
  const yearsDown = body.filter((r) => isYear(r[0])).length >= body.length * 0.8;
  if (yearsDown) { label = 0; numeric[0] = false; }
  if (label < 0) label = 0;
  // Not measurements: row numbers (1, 2, 3…) and a year column sitting beside the values
  for (let c = 0; c < cols; c++) {
    if (!numeric[c] || c === label) continue;
    const v = body.map((r) => toNumber(r[c])).filter((x) => x !== null && x !== undefined);
    const counting = v.length >= 3 && v.every((x, i) => Number.isInteger(x) && (i === 0 || x === v[i - 1] + 1));
    const years = v.length && v.every((x) => Number.isInteger(x) && x >= 1900 && x <= 2100) && /year|period|date/i.test(names[c] || "");
    if (counting || years) numeric[c] = false;
  }
  // A column with one value all the way down (every row "100") has nothing to chart, when others do
  const varies = (c) => {
    const v = body.map((r) => toNumber(r[c])).filter((x) => x !== null && x !== undefined);
    return v.length < 3 || new Set(v).size > 1;
  };
  if (numeric.some((n, c) => n && c !== label && varies(c))) for (let c = 0; c < cols; c++) if (numeric[c] && c !== label && !varies(c)) numeric[c] = false;
  const keep =Array.from({ length: cols }, (_, c) => c === label || (numeric[c] && body.some((r) => toNumber(r[c]) !== null && toNumber(r[c]) !== undefined)));
  const columns = [];
  keep.forEach((k, c) => { if (k) columns.push({ name: names[c] || (c === label ? (yearsDown ? "Year" : "Item") : `Column ${c + 1}`), numeric: c !== label && numeric[c], index: c }); });
  if (columns.filter((c) => c.numeric).length === 0) return null;
  // Repeated labels ("Accra" for each crash type): add the next text column so every row says what it is
  const labels = body.map((r) => r[label] || "");
  const repeats = new Set(labels.filter(Boolean)).size < labels.filter(Boolean).length;
  const second = repeats ? Array.from({ length: cols }, (_, c) => c).find((c) => c !== label && !numeric[c] && body.some((r) => r[c] && toNumber(r[c]) === undefined)) : undefined;
  const labelOf = (r) => (second !== undefined && r[second] && r[second] !== r[label] ? `${r[label] || ""} · ${r[second]}`.replace(/^ · /, "") : r[label] || "");
  const out = body
    .map((r) => columns.map((col) => (col.numeric ? (toNumber(r[col.index]) ?? null) : col.index === label ? labelOf(r) : r[col.index] || "")))
    .filter((r) => r.some((v, i) => columns[i].numeric && v !== null));

  const valueNames = columns.filter((c) => c.numeric).map((c) => c.name);
  const yearCols = valueNames.map(yearIn).filter(Boolean);
  // Years across needs several different years (not "2017 Budget", "2017 Revised" side by side)
  const shape = yearsDown ? "years-down" : valueNames.length >= 3 && yearCols.length >= valueNames.length * 0.6 && new Set(yearCols).size >= 3 ? "years-across" : "categories";
  return {
    title, notes,
    columns: columns.map(({ name, numeric: n }) => ({ name, numeric: n, ...(shape === "years-across" && n && yearIn(name) ? { year: yearIn(name) } : {}) })),
    rows: out,
    shape,
    truncated: body.length >= maxRows,
  };
}

// Bytes to text: UTF-8, or Windows-1252 when that's what the file really is (Excel's default on Windows)
export function decodeText(bytes) {
  const utf8 = new TextDecoder("utf-8").decode(bytes);
  if (!utf8.includes("�")) return utf8;
  try { return new TextDecoder("windows-1252").decode(bytes); } catch { return utf8; }
}
