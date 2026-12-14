// What a typed entry means, and how a value is shown.
// A cell stores exactly what was typed (its "input"). readInput() turns it into a value, plus the number format
// Excel would apply on its own: "12%" is 0.12 shown as a percent, "GH₵1,200" is 1200 in cedis, "5/1/2025" is
// a date (day first, as in Ghana), "'0244" stays text. Dates and times are Excel serial numbers.
import SSF from "ssf";

export const ERRORS = ["#NULL!", "#DIV/0!", "#VALUE!", "#REF!", "#NAME?", "#NUM!", "#N/A", "#GETTING_DATA", "#SPILL!", "#CIRC!", "#CALC!"];
export const isError = (v) => Boolean(v && typeof v === "object" && typeof v.error === "string");
export const error = (code, message) => ({ error: code, ...(message ? { message } : {}) });

const EPOCH = Date.UTC(1899, 11, 30);
export const toSerial = (y, m, d, h = 0, min = 0, s = 0) => (Date.UTC(y, m - 1, d, h, min, s) - EPOCH) / 86400000;
export function fromSerial(n) {
  const d = new Date(EPOCH + Math.round(n * 86400000));
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes(), s: d.getUTCSeconds() };
}
export function todaySerial(now = new Date()) {
  return toSerial(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const monthOf = (s) => MONTHS.indexOf(String(s).slice(0, 3).toLowerCase()) + 1;
const validDate = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
const fullYear = (y) => (y < 100 ? (y < 50 ? 2000 + y : 1900 + y) : y);

const CURRENCIES = [
  { symbol: "GH₵", re: /^(GH₵|GHS|GH¢|₵|¢)\s*/i, format: '"GH₵"#,##0.00' },
  { symbol: "$", re: /^(\$|US\$|USD)\s*/i, format: '"$"#,##0.00' },
  { symbol: "€", re: /^(€|EUR)\s*/i, format: '"€"#,##0.00' },
  { symbol: "£", re: /^(£|GBP)\s*/i, format: '"£"#,##0.00' },
  { symbol: "₦", re: /^(₦|NGN)\s*/i, format: '"₦"#,##0.00' },
];

const NUMBER = /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
function plainNumber(s) {
  if (!s || !NUMBER.test(s) || !/\d/.test(s)) return null;
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

function parseTime(s) {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const sec = Number(m[3] || 0);
  if (m[4]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[4].toLowerCase() === "pm" ? 12 : 0);
  }
  if (h > 23 || min > 59 || sec > 59) return null;
  return { value: (h * 3600 + min * 60 + sec) / 86400, format: m[4] ? "h:mm AM/PM" : m[3] ? "hh:mm:ss" : "hh:mm" };
}

function parseDate(s) {
  let m;
  let y, mo, d;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}:\d{2}(?::\d{2})?))?$/.exec(s))) {
    [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!validDate(y, mo, d)) return null;
    const t = m[4] ? parseTime(m[4]) : null;
    return { value: toSerial(y, mo, d) + (t ? t.value : 0), format: t ? "yyyy-mm-dd hh:mm" : "yyyy-mm-dd" };
  }
  if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s))) {
    // Day first (Ghana, UK); a first number above 12 can only be a day anyway
    [d, mo, y] = [Number(m[1]), Number(m[2]), fullYear(Number(m[3]))];
    if (!validDate(y, mo, d)) return null;
    return { value: toSerial(y, mo, d), format: "dd/mm/yyyy" };
  }
  if ((m = /^(\d{1,2})(?:st|nd|rd|th)?[ -]([A-Za-z]{3,9})\.?,?[ -](\d{2,4})$/.exec(s)) && monthOf(m[2])) {
    [d, mo, y] = [Number(m[1]), monthOf(m[2]), fullYear(Number(m[3]))];
    if (!validDate(y, mo, d)) return null;
    return { value: toSerial(y, mo, d), format: "d mmm yyyy" };
  }
  if ((m = /^([A-Za-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})$/.exec(s)) && monthOf(m[1])) {
    [mo, d, y] = [monthOf(m[1]), Number(m[2]), Number(m[3])];
    if (!validDate(y, mo, d)) return null;
    return { value: toSerial(y, mo, d), format: "d mmm yyyy" };
  }
  if ((m = /^([A-Za-z]{3,9})\.?[ -](\d{4})$/.exec(s)) && monthOf(m[1])) {
    return { value: toSerial(Number(m[2]), monthOf(m[1]), 1), format: "mmm yyyy" };
  }
  return null;
}

// What a typed entry is. kind: "empty" | "formula" | "number" | "boolean" | "text"
export function readInput(input) {
  const raw = input === undefined || input === null ? "" : String(input);
  if (raw === "") return { kind: "empty", value: null };
  if (raw[0] === "=" && raw.length > 1) return { kind: "formula", formula: raw.slice(1) };
  if (raw[0] === "'") return { kind: "text", value: raw.slice(1) };
  const s = raw.trim();
  if (/^(true|false)$/i.test(s)) return { kind: "boolean", value: s.toLowerCase() === "true" };
  const n = plainNumber(s);
  if (n !== null) return { kind: "number", value: n };
  let m;
  if ((m = /^([+-]?[\d.,]+(?:[eE][+-]?\d+)?)\s*%$/.exec(s)) && plainNumber(m[1]) !== null) {
    const v = plainNumber(m[1]) / 100;
    return { kind: "number", value: v, format: /\./.test(m[1]) ? "0.00%" : "0%" };
  }
  const negative = /^-/.test(s) || /^\(.*\)$/.test(s);
  const unsigned = s.replace(/^-|^\(|\)$/g, "").trim();
  for (const cur of CURRENCIES) {
    if (cur.re.test(unsigned)) {
      const v = plainNumber(unsigned.replace(cur.re, ""));
      if (v !== null) return { kind: "number", value: negative ? -v : v, format: cur.format };
    }
  }
  const date = parseDate(s);
  if (date) return { kind: "number", ...date };
  const time = parseTime(s);
  if (time) return { kind: "number", ...time };
  return { kind: "text", value: raw };
}

// The number formats on offer (Format → Number), with an example of each
export const NUMBER_FORMATS = [
  { id: "General", label: "Automatic" },
  { id: "0", label: "Number (no decimals)" },
  { id: "#,##0.00", label: "Number" },
  { id: "0%", label: "Percent" },
  { id: "0.00%", label: "Percent (2 decimals)" },
  { id: '"GH₵"#,##0.00', label: "Cedis (GH₵)" },
  { id: '"$"#,##0.00', label: "Dollars ($)" },
  { id: '"€"#,##0.00', label: "Euros (€)" },
  { id: '"£"#,##0.00', label: "Pounds (£)" },
  { id: "#,##0.00_);[Red](#,##0.00)", label: "Accounting (negatives in red)" },
  { id: "dd/mm/yyyy", label: "Date (14/12/2026)" },
  { id: "d mmm yyyy", label: "Date (14 Dec 2026)" },
  { id: "yyyy-mm-dd", label: "Date (2026-12-14)" },
  { id: "mmm yyyy", label: "Month (Dec 2026)" },
  { id: "h:mm AM/PM", label: "Time (2:30 PM)" },
  { id: "hh:mm", label: "Time (14:30)" },
  { id: "dd/mm/yyyy hh:mm", label: "Date and time" },
  { id: "0.00E+00", label: "Scientific" },
  { id: "# ?/?", label: "Fraction" },
  { id: "@", label: "Plain text" },
];

// Format: the number format's colour, when it has one ([Red])
const COLOR = /\[(Red|Blue|Green|Black|White|Yellow|Magenta|Cyan)\]/i;
const COLORS = { red: "#d93025", blue: "#1a73e8", green: "#188038", black: null, white: "#ffffff", yellow: "#f9ab00", magenta: "#c5221f", cyan: "#12b5cb" };

// How a value is shown. Returns { text, color? }
export function display(value, format) {
  if (value === null || value === undefined || value === "") return { text: "" };
  if (isError(value)) return { text: value.error };
  if (typeof value === "boolean") return { text: value ? "TRUE" : "FALSE" };
  if (typeof value === "string") return { text: value };
  if (typeof value !== "number" || !Number.isFinite(value)) return { text: String(value) };
  const fmt = format && format !== "General" ? format : null;
  if (!fmt) {
    // General: up to 11 significant characters, like Excel
    if (Number.isInteger(value) && Math.abs(value) < 1e11) return { text: String(value) };
    const t = Math.abs(value) >= 1e11 || (Math.abs(value) < 1e-9 && value !== 0) ? value.toExponential(5).replace(/\.?0+e/, "E").replace("e", "E") : String(Number(value.toPrecision(10)));
    return { text: t };
  }
  if (fmt === "@") return { text: String(value) };
  try {
    // Pick the section that applies (positive;negative;zero) to read its colour
    const sections = fmt.split(";");
    const section = value < 0 && sections[1] ? sections[1] : value === 0 && sections[2] ? sections[2] : sections[0];
    const m = COLOR.exec(section);
    return { text: SSF.format(fmt, value), ...(m && COLORS[m[1].toLowerCase()] ? { color: COLORS[m[1].toLowerCase()] } : {}) };
  } catch {
    return { text: String(value) };
  }
}

export const isDateFormat = (fmt) => Boolean(fmt) && SSF.is_date(fmt);

// Add or remove a decimal place in a number format (toolbar .0 / .00). The digits that change are the last
// number placeholder of each section ("#,##0.00" → its "0.00"), never anything inside "quoted text".
export function changeDecimals(format, delta) {
  const base = !format || format === "General" ? "0" : format;
  if (isDateFormat(base) || base === "@") return base;
  return base.split(";").map((section) => {
    let last = null;
    let quoted = false;
    for (let i = 0; i < section.length; i++) {
      const ch = section[i];
      if (ch === '"') { quoted = !quoted; continue; }
      if (quoted || (ch !== "0" && ch !== "#")) continue;
      const m = /^[0#](\.0*)?/.exec(section.slice(i));
      last = { index: i, text: m[0], places: m[1] ? m[1].length - 1 : 0 };
      i += m[0].length - 1;
    }
    if (!last) return section;
    const next = Math.max(0, Math.min(10, last.places + delta));
    return section.slice(0, last.index) + section[last.index] + (next ? "." + "0".repeat(next) : "") + section.slice(last.index + last.text.length);
  }).join(";");
}

// Comparing values the way Excel sorts: numbers, then text (case-insensitive), then booleans, then errors; empty last
export function compareValues(a, b) {
  const rank = (v) => (v === null || v === undefined || v === "" ? 4 : typeof v === "number" ? 0 : typeof v === "string" ? 1 : typeof v === "boolean" ? 2 : 3);
  const ra = rank(a), rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (ra === 0) return a - b;
  if (ra === 1) return a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });
  if (ra === 2) return (a ? 1 : 0) - (b ? 1 : 0);
  return 0;
}
