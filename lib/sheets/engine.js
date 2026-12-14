// The calculation engine: Excel formulas over a workbook, recalculated incrementally.
//
//  - Formulas: fast-formula-parser (parsing, references, 280 functions), with every function it leaves as a stub
//    or lacks filled from formulajs (155 more, dotted names like STDEV.S included), plus XLOOKUP, FILTER,
//    SEQUENCE, OFFSET and INDIRECT written here.
//  - Dependencies are recorded as formulas run (so INDIRECT and OFFSET are tracked too); changing a cell
//    recalculates only what depends on it, transitively.
//  - Dynamic arrays spill into the cells below and to the right (#SPILL! if something's in the way).
//  - Circular references give #CIRC!; formulas that can't be read give #ERROR!.
//
// const calc = new Calc({ sheets: () => [{ id, name }], input: (sheetId, r, c) => string, extent: (sheetId) => { rows, cols } })
// calc.value(sheetId, r, c) · calc.changed(sheetId, r, c) · calc.reset() · calc.recalc() · calc.spill(sheetId, r, c)
import FormulaParser from "fast-formula-parser";
import * as formulajs from "@formulajs/formulajs";
import { readInput, error, isError, toSerial, compareValues } from "./values.js";
import { parseRange } from "./address.js";

const { FormulaError } = FormulaParser;
const VOLATILE = /\b(NOW|TODAY|RAND|RANDBETWEEN|OFFSET|INDIRECT)\s*\(/i;
const MAX_ITER = 200000;

// ---------- values crossing the boundary ----------
function toEngine(v) {
  if (isError(v)) return new FormulaError(v.error);
  return v === undefined ? null : v;
}
function fromEngine(v) {
  if (v instanceof FormulaError || (v && typeof v === "object" && v._error)) {
    const code = v._error || v.error;
    return code === "#CIRC!" ? error(code, "This formula refers back to itself.") : error(code);
  }
  if (v instanceof Error) return error(/^#/.test(v.message) ? v.message : "#VALUE!", v.message);
  if (v instanceof Date) return toSerial(v.getFullYear(), v.getMonth() + 1, v.getDate(), v.getHours(), v.getMinutes(), v.getSeconds());
  if (typeof v === "number" && !Number.isFinite(v)) return error("#NUM!");
  return v === undefined ? null : v;
}
const fjsError = (e) => {
  const code = e && e.message && /^#/.test(e.message) ? e.message : e && e.name === "#N/A" ? "#N/A" : "#VALUE!";
  return new FormulaError(code);
};

// ---------- functions ----------
const isStub = (fn) => typeof fn === "function" && /^\(\)\s*=>\s*\{\s*\}$/.test(fn.toString().replace(/\s+/g, " ").trim());

function adapt(fn) {
  return (...args) => {
    const plain = args.map((a) => (a === undefined || a === null ? undefined : a.omitted ? undefined : a.value));
    // Drop trailing omitted arguments so optional parameters keep their defaults
    while (plain.length && plain[plain.length - 1] === undefined) plain.pop();
    let out;
    try {
      out = fn(...plain);
    } catch (e) {
      throw fjsError(e);
    }
    if (out instanceof Error) throw fjsError(out);
    if (out instanceof Date) return fromEngine(out);
    if (Array.isArray(out) && out.length && !Array.isArray(out[0])) return out.map((x) => [x]);
    return out;
  };
}

const flat = (a) => (Array.isArray(a) ? a.flat(Infinity) : [a]);
const num = (a, d) => {
  const v = a === undefined || a === null || a.omitted ? d : a.value;
  const n = typeof v === "number" ? v : typeof v === "boolean" ? Number(v) : Number(v);
  if (!Number.isFinite(n)) throw FormulaError.VALUE;
  return n;
};
const asGrid = (v) => (Array.isArray(v) ? (Array.isArray(v[0]) ? v : v.map((x) => [x])) : [[v]]);
const wildcard = (pattern) => new RegExp("^" + String(pattern).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/~\*/g, "\u0000").replace(/~\?/g, "\u0001").replace(/\*/g, ".*").replace(/\?/g, ".").replace(/\u0000/g, "\\*").replace(/\u0001/g, "\\?") + "$", "i");
const same = (a, b) => (typeof a === "string" && typeof b === "string" ? a.toLowerCase() === b.toLowerCase() : a === b);

// Where a value is in a list, the XLOOKUP/XMATCH way: mode 0 exact, -1 exact or next smaller, 1 exact or next
// larger, 2 wildcards; dir 1 searches first to last, -1 last to first. -1 when it isn't there.
function findIn(list, target, mode, dir) {
  const order = list.map((_, i) => i);
  if (dir < 0) order.reverse();
  if (mode === 2) {
    const re = wildcard(target);
    return order.find((i) => re.test(String(list[i] ?? ""))) ?? -1;
  }
  let hit = order.find((i) => same(list[i], target)) ?? -1;
  if (hit === -1 && (mode === -1 || mode === 1)) {
    for (const i of order) {
      const v = list[i];
      if (v === null || v === undefined || typeof v !== typeof target) continue;
      const cmp = compareValues(v, target);
      if (mode === -1 && cmp < 0 && (hit === -1 || compareValues(v, list[hit]) > 0)) hit = i;
      if (mode === 1 && cmp > 0 && (hit === -1 || compareValues(v, list[hit]) < 0)) hit = i;
    }
  }
  return hit;
}

const CUSTOM = {
  // XMATCH(lookup_value, lookup_array, [match_mode], [search_mode]): the 1-based position
  XMATCH: (lookup, lookupArr, matchMode, searchMode) => {
    const keys = asGrid(lookupArr.value);
    const list = keys.length >= keys[0].length ? keys.map((r) => r[0]) : keys[0];
    const hit = findIn(list, lookup.value, num(matchMode, 0), num(searchMode, 1));
    if (hit === -1) throw FormulaError.NA;
    return hit + 1;
  },
  // XLOOKUP(lookup_value, lookup_array, return_array, [if_not_found], [match_mode 0|-1|1|2], [search_mode 1|-1])
  XLOOKUP: (lookup, lookupArr, returnArr, ifNotFound, matchMode, searchMode) => {
    const keys = asGrid(lookupArr.value);
    const vertical = keys.length >= keys[0].length;
    const list = vertical ? keys.map((r) => r[0]) : keys[0];
    const ret = asGrid(returnArr.value);
    const hit = findIn(list, lookup.value, num(matchMode, 0), num(searchMode, 1));
    if (hit === -1) {
      if (ifNotFound && !ifNotFound.omitted && ifNotFound.value !== undefined) return ifNotFound.value;
      throw FormulaError.NA;
    }
    if (vertical) {
      if (!ret[hit]) throw FormulaError.REF;
      return ret[hit].length === 1 ? ret[hit][0] : [ret[hit]];
    }
    const column = ret.map((r) => r[hit]);
    return column.length === 1 ? column[0] : column.map((x) => [x]);
  },
  // FILTER(array, include, [if_empty])
  FILTER: (array, include, ifEmpty) => {
    const rows = asGrid(array.value);
    const inc = asGrid(include.value);
    let out;
    if (inc.length === rows.length && inc[0].length === 1) out = rows.filter((_, i) => truthy(inc[i][0]));
    else if (inc.length === 1 && inc[0].length === rows[0].length) out = rows.map((r) => r.filter((_, j) => truthy(inc[0][j]))).filter((r) => r.length);
    else throw FormulaError.VALUE;
    if (!out.length || !out[0].length) {
      if (ifEmpty && !ifEmpty.omitted) return ifEmpty.value;
      return new FormulaError("#CALC!");
    }
    return out;
  },
  // SEQUENCE(rows, [columns], [start], [step])
  SEQUENCE: (rows, cols, start, step) => {
    const R = Math.trunc(num(rows, 1)), C = Math.trunc(num(cols, 1)), s = num(start, 1), d = num(step, 1);
    if (R < 1 || C < 1 || R * C > 100000) throw FormulaError.VALUE;
    return Array.from({ length: R }, (_, i) => Array.from({ length: C }, (_, j) => s + (i * C + j) * d));
  },
};
// Excel criteria: ">100", "<>Laptop", "D*" (wildcards), "=" (blank), 5, TRUE…
export function criterion(crit) {
  const raw = crit && typeof crit === "object" && "value" in crit ? crit.value : crit;
  if (typeof raw === "number" || typeof raw === "boolean") return (v) => v === raw || (typeof raw === "number" && typeof v === "string" && v.trim() !== "" && Number(v) === raw);
  const s = raw === null || raw === undefined ? "" : String(raw);
  const m = /^(<>|>=|<=|=|<|>)?(.*)$/s.exec(s);
  const op = m[1] || "=";
  const text = m[2];
  const n = text.trim() !== "" && Number.isFinite(Number(text)) ? Number(text) : null;
  const blank = (v) => v === null || v === undefined || v === "";
  if (text === "") return op === "<>" ? (v) => !blank(v) : op === "=" ? blank : () => false;
  if (n !== null) {
    const cmp = { "=": (a) => a === n, "<>": (a) => a !== n, "<": (a) => a < n, ">": (a) => a > n, "<=": (a) => a <= n, ">=": (a) => a >= n }[op];
    return (v) => (typeof v === "number" ? cmp(v) : op === "<>");
  }
  if (/^(true|false)$/i.test(text)) {
    const b = text.toLowerCase() === "true";
    return op === "<>" ? (v) => v !== b : (v) => v === b;
  }
  if (op === "=" || op === "<>") {
    const re = /[*?]/.test(text) ? wildcard(text) : null;
    const eq = (v) => (re ? re.test(String(v ?? "")) : typeof v === "string" && v.toLowerCase() === text.toLowerCase());
    return op === "=" ? eq : (v) => !eq(v);
  }
  return (v) => typeof v === "string" && ({ "<": (a) => a < 0, ">": (a) => a > 0, "<=": (a) => a <= 0, ">=": (a) => a >= 0 }[op])(v.localeCompare(text, undefined, { sensitivity: "base" }));
}
const cellsOf = (a) => asGrid(a && typeof a === "object" && "value" in a ? a.value : a).flat();
function ifs(target, pairs) {
  const tgt = target ? cellsOf(target) : null;
  const tests = [];
  for (let i = 0; i < pairs.length; i += 2) tests.push([cellsOf(pairs[i]), criterion(pairs[i + 1])]);
  if (!tests.length) throw FormulaError.VALUE;
  const n = tests[0][0].length;
  if (tests.some(([r]) => r.length !== n) || (tgt && tgt.length !== n)) throw FormulaError.VALUE;
  const hits = [];
  for (let i = 0; i < n; i++) if (tests.every(([r, ok]) => ok(r[i]))) hits.push(tgt ? tgt[i] : true);
  return hits;
}
const numbers = (list) => list.filter((v) => typeof v === "number");
Object.assign(CUSTOM, {
  COUNTIF: (range, crit) => ifs(null, [range, crit]).length,
  COUNTIFS: (...a) => ifs(null, a).length,
  SUMIF: (range, crit, sum) => numbers(ifs(sum && !sum.omitted ? sum : range, [range, crit])).reduce((x, y) => x + y, 0),
  SUMIFS: (sum, ...a) => numbers(ifs(sum, a)).reduce((x, y) => x + y, 0),
  AVERAGEIF: (range, crit, avg) => { const v = numbers(ifs(avg && !avg.omitted ? avg : range, [range, crit])); if (!v.length) throw FormulaError.DIV0; return v.reduce((x, y) => x + y, 0) / v.length; },
  AVERAGEIFS: (avg, ...a) => { const v = numbers(ifs(avg, a)); if (!v.length) throw FormulaError.DIV0; return v.reduce((x, y) => x + y, 0) / v.length; },
  MAXIFS: (max, ...a) => { const v = numbers(ifs(max, a)); return v.length ? Math.max(...v) : 0; },
  MINIFS: (min, ...a) => { const v = numbers(ifs(min, a)); return v.length ? Math.min(...v) : 0; },
  // SORT(array, [sort_index], [sort_order 1|-1], [by_col])
  SORT: (array, index, order, byCol) => {
    let rows = asGrid(array.value).map((r) => r.slice());
    const col = Math.trunc(num(index, 1)) - 1;
    const dir = num(order, 1) < 0 ? -1 : 1;
    const flip = (g) => g[0].map((_, j) => g.map((r) => r[j]));
    const cols = byCol && !byCol.omitted && truthy(byCol.value);
    if (cols) rows = flip(rows);
    if (col < 0 || col >= rows[0].length) throw FormulaError.VALUE;
    rows.sort((a, b) => dir * compareValues(a[col], b[col]));
    return cols ? flip(rows) : rows;
  },
  // SORTBY(array, by_array1, [order1], …)
  SORTBY: (array, ...rest) => {
    const rows = asGrid(array.value);
    const keys = [];
    for (let i = 0; i < rest.length; i += 2) keys.push([cellsOf(rest[i]), num(rest[i + 1], 1) < 0 ? -1 : 1]);
    if (keys.some(([k]) => k.length !== rows.length)) throw FormulaError.VALUE;
    return rows.map((r, i) => [r, i]).sort((a, b) => {
      for (const [k, d] of keys) { const c = compareValues(k[a[1]], k[b[1]]); if (c) return d * c; }
      return a[1] - b[1];
    }).map(([r]) => r);
  },
  // UNIQUE(array, [by_col], [exactly_once])
  UNIQUE: (array, byCol, once) => {
    const rows = asGrid(array.value);
    const sig = (r) => JSON.stringify(r.map((v) => (typeof v === "string" ? v.toLowerCase() : v)));
    const count = new Map();
    for (const r of rows) count.set(sig(r), (count.get(sig(r)) || 0) + 1);
    const seen = new Set();
    const onlyOnce = once && !once.omitted && truthy(once.value);
    const out = rows.filter((r) => { const k = sig(r); if (seen.has(k) || (onlyOnce && count.get(k) > 1)) return false; seen.add(k); return true; });
    return out.length ? out : new FormulaError("#CALC!");
  },
  TRANSPOSE: (array) => { const g = asGrid(array.value); return g[0].map((_, j) => g.map((r) => r[j])); },
});
const truthy = (v) => (typeof v === "boolean" ? v : typeof v === "number" ? v !== 0 : false);

// Reference functions: they get the references themselves, not their values
const REFERENCE = {
  // OFFSET(reference, rows, cols, [height], [width])
  OFFSET: (context, ref, rows, cols, height, width) => {
    const val = (a, d) => (a === undefined || a === null ? d : context.utils.extractRefValue(a).val);
    if (!ref || !ref.ref) throw FormulaError.VALUE;
    const base = ref.ref.from ? ref.ref : { from: ref.ref, to: ref.ref, sheet: ref.ref.sheet };
    const h = Math.trunc(val(height, base.to.row - base.from.row + 1));
    const w = Math.trunc(val(width, base.to.col - base.from.col + 1));
    const r = base.from.row + Math.trunc(val(rows, 0));
    const c = base.from.col + Math.trunc(val(cols, 0));
    if (r < 1 || c < 1 || h < 1 || w < 1) throw FormulaError.REF;
    const sheet = base.sheet || ref.ref.sheet;
    if (h === 1 && w === 1) return { ref: { sheet, row: r, col: c } };
    return { ref: { sheet, from: { row: r, col: c }, to: { row: r + h - 1, col: c + w - 1 } } };
  },
  // INDIRECT(ref_text, [a1]) (A1 style)
  INDIRECT: (context, text) => {
    const t = context.utils.extractRefValue(text).val;
    const rg = parseRange(String(t));
    if (!rg) throw FormulaError.REF;
    const sheet = rg.sheet || context.position.sheet;
    if (rg.r1 === rg.r2 && rg.c1 === rg.c2) return { ref: { sheet, row: rg.r1 + 1, col: rg.c1 + 1 } };
    return { ref: { sheet, from: { row: rg.r1 + 1, col: rg.c1 + 1 }, to: { row: rg.r2 + 1, col: rg.c2 + 1 } } };
  },
};

// Everything formulajs offers that the parser lacks or leaves as a stub, under Excel's names
function buildFunctions(native) {
  const out = {};
  const add = (name, fn) => {
    if (typeof fn !== "function" || REFERENCE[name] || name in out) return;
    if (native[name] && !isStub(native[name])) return;
    out[name] = adapt(fn);
  };
  for (const [name, fn] of Object.entries(formulajs)) {
    if (!/^[A-Z][A-Z0-9]*$/.test(name)) continue;
    add(name, fn);
    if (fn && (typeof fn === "function" || typeof fn === "object")) {
      for (const [sub, subFn] of Object.entries(fn)) if (/^[A-Z]+$/.test(sub)) add(`${name}.${sub}`, subFn);
    }
  }
  // Excel names that formulajs spells without the dot
  const DOTTED = { "STDEV.S": "STDEVS", "STDEV.P": "STDEVP", "VAR.S": "VARS", "VAR.P": "VARP", "PERCENTILE.INC": "PERCENTILEINC", "PERCENTILE.EXC": "PERCENTILEEXC", "QUARTILE.INC": "QUARTILEINC", "QUARTILE.EXC": "QUARTILEEXC", "RANK.EQ": "RANKEQ", "RANK.AVG": "RANKAVG", "MODE.SNGL": "MODESNGL", "MODE.MULT": "MODEMULT", "CEILING.MATH": "CEILINGMATH", "FLOOR.MATH": "FLOORMATH", "NORM.DIST": "NORMDIST", "NORM.INV": "NORMINV", "NORM.S.DIST": "NORMSDIST", "NORM.S.INV": "NORMSINV", "T.TEST": "TTEST", "COVARIANCE.S": "COVARIANCES", "COVARIANCE.P": "COVARIANCEP" };
  for (const [excel, fjs] of Object.entries(DOTTED)) if (!(excel in out) && formulajs[fjs] && (!native[excel] || isStub(native[excel]))) out[excel] = adapt(formulajs[fjs]);
  for (const [name, fn] of Object.entries(CUSTOM)) out[name] = fn;
  return out;
}

let FUNCTIONS = null;
let FUNCTION_NAMES = null;
// Every function a formula can use (for autocomplete and docs)
export function functionNames() {
  if (!FUNCTION_NAMES) {
    const p = new FormulaParser();
    const native = Object.fromEntries(p.supportedFunctions().map((n) => [n, p.functions[n]]));
    FUNCTIONS = FUNCTIONS || buildFunctions(native);
    FUNCTION_NAMES = [...new Set([...Object.keys(native).filter((n) => !isStub(native[n])), ...Object.keys(FUNCTIONS), ...Object.keys(REFERENCE)])].sort();
  }
  return FUNCTION_NAMES;
}

// Excel applies operators item by item over arrays ({1,2}+1, A1:A9>200, (A1:A9="x")*B1:B9), stretching a single
// value, row or column to match. The parser only looks at the first item, so its operator steps are wrapped.
function broadcast(utils) {
  const infix = utils._applyInfix.bind(utils);
  const prefix = utils._applyPrefix.bind(utils);
  const postfix = utils._applyPostfix.bind(utils);
  // Ranges arrive as grids not marked as arrays: the shape is what counts
  const grid = (v) => (Array.isArray(v) ? (Array.isArray(v[0]) ? v : [v]) : null);
  utils._applyInfix = (res1, op, res2) => {
    const a = grid(res1.val, res1.isArray);
    const b = grid(res2.val, res2.isArray);
    if (!a && !b) return infix(res1, op, res2);
    const A = a || [[res1.val]], B = b || [[res2.val]];
    const rows = Math.max(A.length, B.length), cols = Math.max(A[0].length, B[0].length);
    const at = (g, i, j) => {
      const r = g.length === 1 ? 0 : i, c = g[0].length === 1 ? 0 : j;
      return r < g.length && c < g[0].length ? g[r][c] : FormulaError.NA;
    };
    return Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => {
      const x = at(A, i, j), y = at(B, i, j);
      return infix({ val: x, isArray: false }, op, { val: y, isArray: false });
    }));
  };
  utils._applyPrefix = (prefixes, val, isArray) => {
    const g = grid(val, isArray);
    return g ? g.map((row) => row.map((x) => prefix(prefixes, x, false))) : prefix(prefixes, val, isArray);
  };
  utils._applyPostfix = (val, isArray, op) => {
    const g = grid(val, isArray);
    return g ? g.map((row) => row.map((x) => postfix(x, false, op))) : postfix(val, isArray, op);
  };
}

const TOLERANT = new Set(["COUNT", "COUNTA", "COUNTBLANK", "IFERROR", "IFNA", "ISERROR", "ISERR", "ISNA", "ERROR.TYPE", "ISBLANK", "ISNUMBER", "ISTEXT", "ISLOGICAL", "ISNONTEXT", "ISREF", "ISFORMULA", "ISEVEN", "ISODD", "TYPE", "AGGREGATE", "COUNTIF", "COUNTIFS", "SUMIF", "SUMIFS", "AVERAGEIF", "AVERAGEIFS", "MAXIFS", "MINIFS", "XLOOKUP", "XMATCH", "VLOOKUP", "HLOOKUP", "LOOKUP", "MATCH", "XMATCH", "INDEX", "CHOOSE", "SWITCH", "FILTER", "SORT", "SORTBY", "UNIQUE", "TRANSPOSE", "SEQUENCE", "IF", "IFS", "NA"]);
function firstError(v) {
  if (v instanceof FormulaError || (v && typeof v === "object" && !Array.isArray(v) && v._error)) return v;
  if (Array.isArray(v)) for (const x of v) { const e = firstError(x); if (e) return e; }
  return null;
}

// ---------- the workbook ----------
const MAX_DEPTH = 120;
class TooDeep extends Error {
  constructor(at) { super("too deep"); this.at = at; }
}

export class Calc {
  constructor({ sheets, input, extent }) {
    this.sheetsOf = sheets;
    this.inputOf = input;
    this.extentOf = extent || (() => ({ rows: 1000, cols: 52 }));
    this.cache = new Map(); // "id|r|c" → value
    this.deps = new Map(); // dependent → { cells: Set<key>, ranges: [{ id, r1, c1, r2, c2 }] }
    this.cellDependents = new Map(); // key → Set<dependent>
    this.rangeDependents = new Map(); // sheetId → Map<dependent, ranges[]>
    this.spills = new Map(); // key (spilled-into cell) → { anchor, value }
    this.spillsBy = new Map(); // anchor → [keys]
    this.spillAreas = new Map(); // anchor → { id, r1, c1, r2, c2 } the area its result needs (even when blocked)
    this.volatile = new Set();
    this.stack = [];
    this.onStack = new Set();
    this.dirty = new Set();
    // The parser isn't re-entrant: a formula reading another formula cell that isn't computed yet parses that
    // one while the first is mid-parse. So each nesting depth gets its own parser.
    this.parsers = [];
  }

  parserAt(depth) {
    if (this.parsers[depth]) return this.parsers[depth];
    const p = new FormulaParser({ onCell: (ref) => this.readCell(ref), onRange: (ref) => this.readRange(ref) });
    const native = Object.fromEntries(p.supportedFunctions().map((n) => [n, p.functions[n]]));
    FUNCTIONS = FUNCTIONS || buildFunctions(native);
    const parser = new FormulaParser({
      functions: FUNCTIONS,
      functionsNeedContext: REFERENCE,
      onCell: (ref) => this.readCell(ref),
      onRange: (ref) => this.readRange(ref),
    });
    // OFFSET and INDIRECT take references, not values; Kowari's SUMIF/AVERAGEIF take values like the others
    const own = new Set(Object.keys(CUSTOM));
    parser.funsNeedContextAndNoDataRetrieve = parser.funsNeedContextAndNoDataRetrieve.filter((n) => !own.has(n)).concat(Object.keys(REFERENCE));
    parser.funsNeedContext = parser.funsNeedContext.filter((n) => !own.has(n));
    broadcast(parser.utils);
    // A formula that is only a reference to a cell holding an error (=A1 where A1 is #DIV/0!) is that error;
    // the parser turns it into #VALUE!
    const check = parser.checkFormulaResult.bind(parser);
    parser.checkFormulaResult = (result, allowReturnArray) => {
      if (allowReturnArray && result && typeof result === "object" && result.ref && !(result instanceof FormulaError)) {
        const v = parser.retrieveRef(result);
        if (v instanceof FormulaError) return v;
        return check(v, allowReturnArray);
      }
      return check(result, allowReturnArray);
    };
    // An error inside a function's arguments is its result (SUM over a #DIV/0! is #DIV/0!), as in Excel,
    // except for functions that test for, count around or look past errors
    const passing = new Set(parser.funsNeedContext);
    for (const [name, fn] of Object.entries(parser.functions)) {
      if (TOLERANT.has(name) || passing.has(name) || typeof fn !== "function") continue;
      parser.functions[name] = (...args) => {
        for (const a of args) {
          const err = firstError(a && typeof a === "object" && "value" in a ? a.value : null);
          if (err) return err;
        }
        return fn(...args);
      };
    }
    this.parsers[depth] = parser;
    return parser;
  }

  sheetByName(name) {
    if (!name) return null;
    const lower = String(name).toLowerCase();
    return this.sheetsOf().find((s) => s.name.toLowerCase() === lower) || null;
  }
  sheetById(id) {
    return this.sheetsOf().find((s) => s.id === id) || null;
  }
  k(id, r, c) {
    return `${id}|${r}|${c}`;
  }

  // ---------- reading cells from formulas (and recording what each formula reads) ----------
  depOf(dependent) {
    let d = this.deps.get(dependent);
    if (!d) this.deps.set(dependent, (d = { cells: new Set(), ranges: [] }));
    return d;
  }
  readCell({ sheet, row, col }) {
    const s = this.sheetByName(sheet);
    if (!s) return new FormulaError("#REF!");
    const key = this.k(s.id, row - 1, col - 1);
    const me = this.stack[this.stack.length - 1];
    if (me) {
      this.depOf(me).cells.add(key);
      let set = this.cellDependents.get(key);
      if (!set) this.cellDependents.set(key, (set = new Set()));
      set.add(me);
    }
    return toEngine(this.valueOfKey(s.id, row - 1, col - 1, key));
  }
  readRange({ sheet, from, to }) {
    const s = this.sheetByName(sheet);
    if (!s) return [[new FormulaError("#REF!")]];
    const ext = this.extentOf(s.id);
    const r1 = from.row - 1, c1 = from.col - 1;
    // Whole columns/rows stop at the data's edge
    const r2 = Math.min(to.row - 1, Math.max(r1, ext.rows - 1));
    const c2 = Math.min(to.col - 1, Math.max(c1, ext.cols - 1));
    const me = this.stack[this.stack.length - 1];
    if (me) {
      const range = { id: s.id, r1, c1, r2: to.row - 1, c2: to.col - 1 };
      this.depOf(me).ranges.push(range);
      let bySheet = this.rangeDependents.get(s.id);
      if (!bySheet) this.rangeDependents.set(s.id, (bySheet = new Map()));
      if (!bySheet.has(me)) bySheet.set(me, []);
      bySheet.get(me).push(range);
    }
    const out = [];
    for (let r = r1; r <= r2; r++) {
      const row = [];
      for (let c = c1; c <= c2; c++) row.push(toEngine(this.valueOfKey(s.id, r, c, this.k(s.id, r, c))));
      out.push(row);
    }
    return out;
  }

  // ---------- values ----------
  value(sheetId, r, c) {
    return this.top(sheetId, r, c, this.k(sheetId, r, c));
  }
  // Long chains (a running total down 5,000 rows) would overflow the call stack if computed by recursion alone.
  // Past MAX_DEPTH the deeper cell is computed first, from a fresh stack, and the outer formula starts again.
  top(sheetId, r, c, key) {
    if (this.stack.length) return this.valueOfKey(sheetId, r, c, key);
    const pending = [[sheetId, r, c, key]];
    for (let guard = 0; guard < MAX_ITER; guard++) {
      const [id, rr, cc, kk] = pending[pending.length - 1];
      try {
        const v = this.valueOfKey(id, rr, cc, kk);
        pending.pop();
        if (!pending.length) return v;
      } catch (e) {
        if (!(e instanceof TooDeep)) throw e;
        // Coming back round to a cell already waiting: a long circular chain
        if (pending.some((p) => p[3] === e.at[3])) this.cache.set(e.at[3], error("#CIRC!", "This formula refers back to itself."));
        else pending.push(e.at);
      }
    }
    return error("#CALC!", "This calculation is too long.");
  }
  valueOfKey(sheetId, r, c, key) {
    if (this.cache.has(key)) return this.cache.get(key);
    const input = this.inputOf(sheetId, r, c);
    const read = readInput(input);
    if (read.kind === "empty") {
      const spill = this.spills.get(key);
      return spill ? spill.value : null;
    }
    if (read.kind !== "formula") {
      this.cache.set(key, read.value);
      return read.value;
    }
    if (this.onStack.has(key)) return error("#CIRC!", "This formula refers back to itself.");
    if (this.stack.length >= MAX_DEPTH) throw new TooDeep([sheetId, r, c, key]);
    const value = this.evaluate(sheetId, r, c, key, read.formula);
    this.cache.set(key, value);
    return value;
  }

  evaluate(sheetId, r, c, key, formula) {
    const sheet = this.sheetById(sheetId);
    this.clearDeps(key);
    if (VOLATILE.test(formula)) this.volatile.add(key); else this.volatile.delete(key);
    const parser = this.parserAt(this.stack.length);
    this.stack.push(key);
    this.onStack.add(key);
    let out;
    try {
      out = parser.parse(formula, { sheet: sheet ? sheet.name : "", row: r + 1, col: c + 1 }, true);
    } catch (e) {
      // The parser wraps whatever a callback throws as #ERROR! with the original in .details
      if (e instanceof TooDeep) throw e;
      if (e && e.details instanceof TooDeep) throw e.details;
      const msg = e && e.message ? String(e.message).split("\n")[0].slice(0, 200) : "";
      // The parser reports an unknown function as #ERROR! "Function X is not implemented."
      out = /not implemented|is not defined/i.test(msg) ? error("#NAME?", msg.replace(/^Function (\S+) is not implemented\.?/, "There's no function called $1."))
        : (e instanceof FormulaError || (e && e._error)) && e._error !== "#ERROR!" ? e
        : error("#ERROR!", msg && !/^#/.test(msg) ? msg : "The formula couldn't be read. Check brackets, commas and quotes.");
    } finally {
      this.stack.pop();
      this.onStack.delete(key);
    }
    // A circular reference anywhere below makes this one circular too
    let value = out && out._error === "#REF!" && this.circularBelow(key) ? error("#CIRC!", "This formula refers back to itself.") : fromEngine(out);
    if (Array.isArray(out)) value = this.spillFrom(sheetId, r, c, key, out);
    else this.clearSpill(key);
    return value;
  }

  circularBelow(key) {
    const seen = new Set();
    const walk = (k) => {
      const d = this.deps.get(k);
      if (!d) return false;
      for (const x of d.cells) {
        if (x === key) return true;
        if (!seen.has(x)) { seen.add(x); if (walk(x)) return true; }
      }
      return false;
    };
    return walk(key);
  }

  // ---------- spilling ----------
  spillFrom(sheetId, r, c, key, grid) {
    const rows = grid.length;
    const cols = Math.max(...grid.map((row) => (Array.isArray(row) ? row.length : 1)));
    const old = this.spillsBy.get(key) || [];
    this.spillAreas.set(key, { id: sheetId, r1: r, c1: c, r2: r + rows - 1, c2: c + cols - 1 });
    const fresh = [];
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        if (!i && !j) continue;
        const k = this.k(sheetId, r + i, c + j);
        const other = this.spills.get(k);
        const blocked = readInput(this.inputOf(sheetId, r + i, c + j)).kind !== "empty" || (other && other.anchor !== key);
        if (blocked) {
          this.clearSpill(key);
          return error("#SPILL!", "The cells this result would spill into aren't empty.");
        }
        fresh.push([k, fromEngine(Array.isArray(grid[i]) ? grid[i][j] : grid[i])]);
      }
    }
    // Cells the previous result covered but this one doesn't (and the ones it now covers) change
    const now = new Set(fresh.map(([k]) => k));
    for (const k of old) if (!now.has(k)) { this.spills.delete(k); this.markDependents(k); }
    for (const [k, v] of fresh) {
      const prev = this.spills.get(k);
      this.spills.set(k, { anchor: key, value: v });
      if (!prev || prev.value !== v) this.markDependents(k);
    }
    this.spillsBy.set(key, [...now]);
    const first = Array.isArray(grid[0]) ? grid[0][0] : grid[0];
    return fromEngine(first);
  }
  clearSpill(anchor, forget = false) {
    if (forget) this.spillAreas.delete(anchor);
    const old = this.spillsBy.get(anchor);
    if (!old) return;
    for (const k of old) { this.spills.delete(k); this.markDependents(k); }
    this.spillsBy.delete(anchor);
  }
  // The formula that spilled into a cell, if any: { sheetId, r, c }
  spill(sheetId, r, c) {
    const s = this.spills.get(this.k(sheetId, r, c));
    if (!s) return null;
    const [id, rr, cc] = s.anchor.split("|");
    return { sheetId: id, r: Number(rr), c: Number(cc) };
  }

  // ---------- change ----------
  clearDeps(key) {
    const d = this.deps.get(key);
    if (!d) return;
    for (const cell of d.cells) this.cellDependents.get(cell)?.delete(key);
    for (const rg of d.ranges) this.rangeDependents.get(rg.id)?.delete(key);
    this.deps.delete(key);
  }
  markDependents(key) {
    const [id, r, c] = key.split("|");
    const rr = Number(r), cc = Number(c);
    const out = new Set(this.cellDependents.get(key) || []);
    const bySheet = this.rangeDependents.get(id);
    if (bySheet) for (const [dep, ranges] of bySheet) if (ranges.some((g) => rr >= g.r1 && rr <= g.r2 && cc >= g.c1 && cc <= g.c2)) out.add(dep);
    for (const d of out) this.dirty.add(d);
    return out;
  }
  // A cell's input changed: it and everything depending on it (transitively) recalculates
  changed(sheetId, r, c) {
    const start = this.k(sheetId, r, c);
    const queue = [start];
    const seen = new Set();
    let n = 0;
    while (queue.length && n++ < MAX_ITER) {
      const k = queue.pop();
      if (seen.has(k)) continue;
      seen.add(k);
      this.cache.delete(k);
      if (k === start) {
        this.clearSpill(k, true);
        // Typing into (or clearing) a cell a formula spills into reruns that formula
        for (const [anchor, a] of this.spillAreas) if (anchor !== k && a.id === sheetId && r >= a.r1 && r <= a.r2 && c >= a.c1 && c <= a.c2 && !seen.has(anchor)) queue.push(anchor);
      }
      this.dirty.delete(k);
      for (const d of this.markDependents(k)) if (!seen.has(d)) queue.push(d);
      // A spill anchor that changes takes its spilled cells' dependents with it
      for (const sk of this.spillsBy.get(k) || []) if (!seen.has(sk)) queue.push(sk);
    }
    for (const k of seen) this.dirty.add(k);
  }
  // Recalculate everything that changed (and volatile formulas). Returns the keys that were recomputed.
  recalc({ volatile = true } = {}) {
    if (volatile) for (const k of this.volatile) this.changedKey(k);
    const done = [];
    let n = 0;
    while (this.dirty.size && n++ < MAX_ITER) {
      const k = this.dirty.values().next().value;
      this.dirty.delete(k);
      this.cache.delete(k);
      const [id, r, c] = k.split("|");
      this.top(id, Number(r), Number(c), k);
      done.push(k);
    }
    return done;
  }
  changedKey(k) {
    const [id, r, c] = k.split("|");
    this.changed(id, Number(r), Number(c));
  }
  // Forget everything (a sheet was renamed, rows were inserted…)
  reset() {
    this.cache.clear();
    this.deps.clear();
    this.cellDependents.clear();
    this.rangeDependents.clear();
    this.spills.clear();
    this.spillsBy.clear();
    this.spillAreas.clear();
    this.volatile.clear();
    this.dirty.clear();
  }
  // Compute every formula once (spills need their anchors computed before anyone reads them)
  primeAll(formulaCells) {
    for (const [id, r, c] of formulaCells) this.value(id, r, c);
    this.recalc({ volatile: false });
  }
}

// One-off: evaluate a whole workbook given as { sheets: [{ id, name, cells: { "r:c": input } }] }
export function evaluateWorkbook(book) {
  const byId = new Map(book.sheets.map((s) => [s.id, s]));
  const extent = new Map(book.sheets.map((s) => {
    let rows = 0, cols = 0;
    for (const k of Object.keys(s.cells || {})) { const [r, c] = k.split(":").map(Number); rows = Math.max(rows, r + 1); cols = Math.max(cols, c + 1); }
    return [s.id, { rows, cols }];
  }));
  const calc = new Calc({
    sheets: () => book.sheets.map((s) => ({ id: s.id, name: s.name })),
    input: (id, r, c) => byId.get(id)?.cells?.[`${r}:${c}`],
    extent: (id) => extent.get(id) || { rows: 0, cols: 0 },
  });
  const formulas = [];
  for (const s of book.sheets) for (const [k, v] of Object.entries(s.cells || {})) if (typeof v === "string" && v[0] === "=") { const [r, c] = k.split(":").map(Number); formulas.push([s.id, r, c]); }
  calc.primeAll(formulas);
  return calc;
}
