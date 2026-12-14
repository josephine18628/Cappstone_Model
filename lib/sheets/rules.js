// Conditional formatting: rules that colour cells by their values. Each rule covers a range:
//   { type: "gt"|"lt"|"between"|"eq"|"ne"|"text"|"blank"|"notblank"|"error"|"top"|"bottom"|"above"|"below"|"duplicate"|"formula",
//     value, value2, style: { bg, fc, b } }
//   { type: "scale", color }   a colour scale from white to `color` (low → high)
//   { type: "bar", color }     data bars
// The first rule (in order) that styles a cell wins for each property, as in Excel's "stop if true" order.
import { parseRange } from "./address.js";
import { isError } from "./values.js";

export const RULE_TYPES = [
  { id: "gt", label: "Greater than", inputs: 1 }, { id: "lt", label: "Less than", inputs: 1 }, { id: "between", label: "Between", inputs: 2 },
  { id: "eq", label: "Equal to", inputs: 1 }, { id: "ne", label: "Not equal to", inputs: 1 }, { id: "text", label: "Text contains", inputs: 1 },
  { id: "blank", label: "Is empty", inputs: 0 }, { id: "notblank", label: "Is not empty", inputs: 0 }, { id: "error", label: "Is an error", inputs: 0 },
  { id: "top", label: "Top N", inputs: 1 }, { id: "bottom", label: "Bottom N", inputs: 1 }, { id: "above", label: "Above average", inputs: 0 },
  { id: "below", label: "Below average", inputs: 0 }, { id: "duplicate", label: "Duplicate values", inputs: 0 },
  { id: "formula", label: "Custom formula", inputs: 1 }, { id: "scale", label: "Colour scale", inputs: 0 }, { id: "bar", label: "Data bars", inputs: 0 },
];

const num = (v) => (typeof v === "number" ? v : v !== "" && v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : null);
const same = (a, b) => (typeof a === "string" && typeof b === "string" ? a.toLowerCase() === b.toLowerCase() : num(a) !== null && num(b) !== null ? num(a) === num(b) : a === b);

function mix(hex, t) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  const [r, g, b] = m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : [42, 120, 214];
  const ch = (c) => Math.round(255 + (c - 255) * t).toString(16).padStart(2, "0");
  return `#${ch(r)}${ch(g)}${ch(b)}`;
}

// Precompute what each rule needs about its whole range (ranks, averages, duplicates, min/max)
// valueAt(r, c) gives a cell's computed value; formulaTest(rule, r, c) evaluates a custom formula rule.
export function prepareRules(rules, valueAt, extent) {
  return rules.map((rule) => {
    const rg = parseRange(rule.range || "");
    if (!rg) return null;
    const area = { r1: rg.r1, c1: rg.c1, r2: Math.min(rg.r2, extent.rows - 1), c2: Math.min(rg.c2, extent.cols - 1) };
    const prep = { rule, rg };
    if (["top", "bottom", "above", "below", "scale", "bar", "duplicate"].includes(rule.type)) {
      const nums = [];
      const counts = new Map();
      for (let r = area.r1; r <= area.r2; r++) for (let c = area.c1; c <= area.c2; c++) {
        const v = valueAt(r, c);
        const n = num(v);
        if (n !== null && typeof v !== "boolean") nums.push(n);
        if (v !== null && v !== "" && v !== undefined && !isError(v)) { const k = typeof v === "string" ? "s" + v.toLowerCase() : "n" + v; counts.set(k, (counts.get(k) || 0) + 1); }
      }
      nums.sort((a, b) => a - b);
      prep.min = nums[0];
      prep.max = nums[nums.length - 1];
      prep.avg = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
      const n = Math.max(1, Math.floor(Number(rule.value) || 10));
      prep.topCut = nums.length ? nums[Math.max(0, nums.length - n)] : Infinity;
      prep.bottomCut = nums.length ? nums[Math.min(nums.length - 1, n - 1)] : -Infinity;
      prep.counts = counts;
    }
    return prep;
  }).filter(Boolean);
}

// The look a cell gets from the rules: { bg?, fc?, b?, bar?: { pct, color } } or null
export function ruleStyle(prepared, r, c, v, formulaTest) {
  let out = null;
  const add = (style) => { out = out || {}; for (const [k, x] of Object.entries(style || {})) if (x !== undefined && x !== null && !(k in out)) out[k] = x; };
  for (const p of prepared) {
    const { rule, rg } = p;
    if (r < rg.r1 || r > rg.r2 || c < rg.c1 || c > rg.c2) continue;
    const n = num(v);
    const isNum = n !== null && typeof v !== "boolean" && v !== "" && v !== null;
    let hit = false;
    switch (rule.type) {
      case "gt": hit = isNum && num(rule.value) !== null && n > num(rule.value); break;
      case "lt": hit = isNum && num(rule.value) !== null && n < num(rule.value); break;
      case "between": { const lo = num(rule.value), hi = num(rule.value2); hit = isNum && lo !== null && hi !== null && n >= Math.min(lo, hi) && n <= Math.max(lo, hi); break; }
      case "eq": hit = v !== null && v !== "" && same(v, rule.value); break;
      case "ne": hit = v !== null && v !== "" && !same(v, rule.value); break;
      case "text": hit = typeof v === "string" && String(rule.value || "") !== "" && v.toLowerCase().includes(String(rule.value).toLowerCase()); break;
      case "blank": hit = v === null || v === "" || v === undefined; break;
      case "notblank": hit = !(v === null || v === "" || v === undefined); break;
      case "error": hit = isError(v); break;
      case "top": hit = isNum && n >= p.topCut; break;
      case "bottom": hit = isNum && n <= p.bottomCut; break;
      case "above": hit = isNum && n > p.avg; break;
      case "below": hit = isNum && n < p.avg; break;
      case "duplicate": hit = v !== null && v !== "" && !isError(v) && (p.counts.get(typeof v === "string" ? "s" + v.toLowerCase() : "n" + v) || 0) > 1; break;
      case "formula": hit = Boolean(formulaTest && formulaTest(rule, r - rg.r1, c - rg.c1)); break;
      case "scale":
        if (isNum && p.max !== undefined) add({ bg: mix(rule.color, p.max === p.min ? 0.5 : 0.12 + 0.68 * ((n - p.min) / (p.max - p.min))) });
        continue;
      case "bar":
        if (isNum && p.max !== undefined && p.max > 0) add({ bar: { pct: Math.max(0, Math.min(1, n / p.max)), color: rule.color || "#2a78d6" } });
        continue;
    }
    if (hit) add(rule.style || { bg: "#fff1d6" });
  }
  return out;
}
