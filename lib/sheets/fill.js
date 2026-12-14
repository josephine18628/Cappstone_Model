// Dragging the fill handle, as Excel does it: a selection's pattern continues (1, 2 → 3, 4; Mon → Tue;
// Jan 2027 → Feb 2027; "Item 1" → "Item 2"; dates by day, month or year), a single number or text is copied,
// and formulas move their relative references. Works along one line of cells at a time.
import { readInput, fromSerial, toSerial } from "./values.js";
import { moveFormula } from "./refs.js";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const LISTS = [DAYS, MONTHS, DAYS.map((d) => d.slice(0, 3)), MONTHS.map((m) => m.slice(0, 3)), ["q1", "q2", "q3", "q4"]];

// Keep the case the person typed: "monday" / "Monday" / "MONDAY"
function cased(word, like) {
  if (like === like.toUpperCase() && like.length > 1) return word.toUpperCase();
  if (like[0] === like[0].toUpperCase()) return word[0].toUpperCase() + word.slice(1);
  return word;
}
function inList(text) {
  const t = String(text).trim().toLowerCase();
  for (const list of LISTS) { const i = list.indexOf(t); if (i > -1) return { list, i }; }
  return null;
}

// What kind of series a line of inputs is
function analyse(inputs) {
  const read = inputs.map((x) => readInput(x));
  if (read.every((r) => r.kind === "formula")) return { kind: "formula" };
  if (read.every((r) => r.kind === "number")) {
    const dateLike = read.every((r) => r.format && /[dmy]/i.test(r.format) && !/h/.test(r.format));
    if (read.length === 1) return dateLike ? { kind: "date", unit: read[0].format === "mmm yyyy" ? "month" : "day", step: 1, last: read[0].value, format: read[0].format } : { kind: "copy" };
    const vals = read.map((r) => r.value);
    if (dateLike) {
      const ds = vals.map(fromSerial);
      const months = (a, b) => (b.y - a.y) * 12 + (b.m - a.m);
      const sameDay = ds.every((d) => d.d === ds[0].d);
      if (sameDay) {
        const step = months(ds[0], ds[1]);
        if (step && ds.every((d, i) => !i || months(ds[i - 1], d) === step)) return { kind: "date", unit: step % 12 ? "month" : "year", step: step % 12 ? step : step / 12, last: vals[vals.length - 1], format: read[0].format };
      }
    }
    const step = vals[1] - vals[0];
    const linear = vals.every((v, i) => !i || Math.abs(v - vals[i - 1] - step) < 1e-9);
    if (linear) return { kind: dateLike ? "date" : "linear", unit: "day", step, last: vals[vals.length - 1], format: read[0].format, sample: inputs[inputs.length - 1] };
    // No steady step: a least-squares trend, like Excel's
    const n = vals.length, xs = vals.map((_, i) => i);
    const mx = (n - 1) / 2, my = vals.reduce((a, b) => a + b, 0) / n;
    const slope = xs.reduce((a, x, i) => a + (x - mx) * (vals[i] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
    return { kind: "trend", slope, intercept: my - slope * mx, n };
  }
  // Text: named lists, or text ending in a number
  if (read.every((r) => r.kind === "text")) {
    const hits = inputs.map(inList);
    if (hits.every((h) => h && h.list === hits[0].list)) {
      const step = hits.length > 1 ? hits[1].i - hits[0].i : 1;
      return { kind: "list", list: hits[0].list, step, last: hits[hits.length - 1].i, like: String(inputs[inputs.length - 1]).trim() };
    }
    const nums = inputs.map((x) => /^(.*?)(\d+)(\D*)$/.exec(String(x)));
    if (nums.every((m) => m && m[1] === nums[0][1] && m[3] === nums[0][3])) {
      const vals = nums.map((m) => Number(m[2]));
      const step = vals.length > 1 ? vals[1] - vals[0] : 1;
      return { kind: "numbered", prefix: nums[0][1], suffix: nums[0][3], step, last: vals[vals.length - 1], width: nums[nums.length - 1][2].length };
    }
  }
  return { kind: "copy" };
}

function addMonths(serial, n) {
  const d = fromSerial(serial);
  const total = d.y * 12 + (d.m - 1) + n;
  const y = Math.floor(total / 12), m = (total % 12) + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return toSerial(y, m, Math.min(d.d, last));
}

// Format a serial date the way the source was typed (its readInput format)
function dateText(serial, format) {
  const d = fromSerial(serial);
  const p = (n) => String(n).padStart(2, "0");
  const mon = MONTHS[d.m - 1].slice(0, 3);
  if (format === "yyyy-mm-dd") return `${d.y}-${p(d.m)}-${p(d.d)}`;
  if (format === "d mmm yyyy") return `${d.d} ${mon[0].toUpperCase() + mon.slice(1)} ${d.y}`;
  if (format === "mmm yyyy") return `${mon[0].toUpperCase() + mon.slice(1)} ${d.y}`;
  return `${p(d.d)}/${p(d.m)}/${d.y}`;
}

// The next `count` inputs after a line of source inputs. `back` fills backwards (up/left): the series runs the
// other way. For formulas, `offset(k)` is the [dRows, dCols] from the matching source cell.
export function continueSeries(inputs, count, { back = false, offset } = {}) {
  const src = back ? [...inputs].reverse() : inputs;
  const a = analyse(src.filter((x) => x !== undefined && x !== null && x !== ""));
  const out = [];
  for (let k = 1; k <= count; k++) {
    const i = (k - 1) % src.length; // which source cell this one repeats
    const n = k; // how many steps past the last source cell
    switch (a.kind) {
      case "formula": {
        const source = src[i];
        const [dr, dc] = offset ? offset(k) : [0, 0];
        out.push(source && source[0] === "=" ? "=" + moveFormula(source.slice(1), dr, dc) : source ?? "");
        break;
      }
      case "linear": {
        const v = a.last + a.step * n;
        out.push(String(Number(v.toPrecision(15))));
        break;
      }
      case "trend": out.push(String(Number((a.intercept + a.slope * (a.n - 1 + n)).toPrecision(15)))); break;
      case "date": {
        const v = a.unit === "month" ? addMonths(a.last, a.step * n) : a.unit === "year" ? addMonths(a.last, a.step * 12 * n) : a.last + a.step * n;
        out.push(dateText(v, a.format));
        break;
      }
      case "list": {
        const len = a.list.length;
        out.push(cased(a.list[(((a.last + a.step * n) % len) + len) % len], a.like));
        break;
      }
      case "numbered": {
        const v = Math.max(0, a.last + a.step * n);
        out.push(a.prefix + String(v).padStart(a.width, "0") + a.suffix);
        break;
      }
      default: out.push(src[i] ?? "");
    }
  }
  return out;
}
