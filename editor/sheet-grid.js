// The spreadsheet grid: drawn on a canvas (fast with many rows), scrolled by a native scroller laid over it.
// It knows nothing about Yjs or formulas: the workbook hands it a `view` of the active sheet:
//   view.cell(r, c) → { text, color, align, style, note, list, error } | null      (what to draw)
//   view.colWidth(c), view.rowHeight(r), view.merges(), view.freeze(), view.rows(), view.cols()
//   view.remote() → [{ color, name, sel }]   view.rules(r, c) → { bg?, fc?, bar?: { pct, color } }
//   view.filter() → { range, active: Set<col> } | null   view.spill(r, c) → { r1, c1, r2, c2 } | null
// and reports what people do through callbacks (select, edit, resize, fill, contextmenu, filterButton…).
import { a1, colName, parseRange } from "../lib/sheets/address.js";

const HEADER_W = 46;
const HEADER_H = 24;
const PAD = 4;
const FILL = 7;
// Dark text on light backgrounds, light text on dark ones
function inkOn(bg, fallback) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(bg || "");
  if (!m) return fallback;
  const hex = m[1].length === 3 ? m[1].split("").map((x) => x + x).join("") : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.55 ? "#202020" : "#f4f4f4";
}
// Text size in pixels. Points are 4/3 of a pixel, but Kowari's default font (Geist) is wider than Excel's
// Calibri, so it's drawn a little smaller: numbers that fit a column in Excel fit here too.
export function pxSize(style) {
  const pt = (style && style.fs) || 11;
  return style && style.ff ? pt * (4 / 3) : pt * 1.2;
}
const DEFAULT_LINE = 24; // pixels in a "line" of wheel scrolling
const REF_COLORS = ["#2a78d6", "#d93025", "#7b2fbf", "#188038", "#e37400", "#c5167f", "#0f9fb5"];

export class Grid {
  constructor(host, view, on) {
    this.host = host;
    this.view = view;
    this.on = on;
    this.zoom = 1;
    this.sel = { r1: 0, c1: 0, r2: 0, c2: 0, ar: 0, ac: 0 };
    this.refs = []; // formula references to outline while editing
    this.marquee = null; // copied range
    this.editing = null;
    host.classList.add("sg");
    this.canvas = document.createElement("canvas");
    this.canvas.className = "sg-canvas";
    this.scroller = document.createElement("div");
    this.scroller.className = "sg-scroll";
    this.spacer = document.createElement("div");
    this.spacer.className = "sg-spacer";
    this.scroller.append(this.spacer);
    this.overlay = document.createElement("div");
    this.overlay.className = "sg-overlay";
    host.append(this.canvas, this.scroller, this.overlay);
    this.ctx = this.canvas.getContext("2d");
    this.colors = {};
    this.readTheme();
    this.measureCache = new Map();
    this.layout();
    this.bind();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
  }

  // ---------- theme ----------
  readTheme() {
    const cs = getComputedStyle(this.host);
    const v = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
    this.colors = {
      bg: v("--fu-surface", "#fff"), ink: v("--fu-ink", "#202020"), muted: v("--fu-muted", "#747474"), line: v("--sg-grid", v("--fu-line", "#e6e6e6")),
      head: v("--fu-sunken", "#fafafa"), headLine: v("--fu-line-strong", "#d9d9d9"), accent: v("--fu-accent", "#4928fd"),
      headOn: v("--sg-head-on", "#e8e4ff"), headInk: v("--fu-body", "#2d2d2d"), selFill: v("--sg-sel", "rgba(73,40,253,0.08)"),
    };
    this.dark = document.documentElement.getAttribute("data-theme") === "dark";
    this.draw();
  }

  // ---------- geometry ----------
  // Prefix sums of column widths and row heights (recomputed when sizes or the sheet change)
  layout() {
    const z = this.zoom;
    const cols = this.view.cols(), rows = this.view.rows();
    this.colPos = new Float64Array(cols + 1);
    for (let c = 0; c < cols; c++) this.colPos[c + 1] = this.colPos[c] + this.view.colWidth(c) * z;
    this.rowPos = new Float64Array(rows + 1);
    for (let r = 0; r < rows; r++) this.rowPos[r + 1] = this.rowPos[r] + this.view.rowHeight(r) * z;
    const fr = this.view.freeze();
    this.fr = Math.min(fr.rows || 0, rows - 1);
    this.fc = Math.min(fr.cols || 0, cols - 1);
    this.hw = HEADER_W * Math.max(1, z) + (rows > 9999 ? 10 : 0);
    this.hh = HEADER_H * Math.max(1, z);
    this.frozenW = this.colPos[this.fc];
    this.frozenH = this.rowPos[this.fr];
    // The scroller's content: everything except the frozen part (that never scrolls)
    this.spacer.style.width = `${this.hw + this.colPos[cols] - this.frozenW + 120}px`;
    this.spacer.style.height = `${this.hh + this.rowPos[rows] - this.frozenH + 120}px`;
    this.draw();
  }
  resize() {
    const r = this.host.getBoundingClientRect();
    this.w = Math.max(50, r.width);
    this.h = Math.max(50, r.height);
    const dpr = window.devicePixelRatio || 1;
    this.dpr = dpr;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.h}px`;
    this.draw();
  }
  // Scrolling moves by whole rows and columns, as in Excel, so no row is left half under the frozen panes or
  // the headers. Wheel and trackpad movement add up until it's worth a row (or column), then the grid steps.
  wheel(e) {
    const line = e.deltaMode === 1 ? DEFAULT_LINE : e.deltaMode === 2 ? this.h : 1;
    let dx = e.deltaX * line, dy = e.deltaY * line;
    if (e.shiftKey && !dx) { dx = dy; dy = 0; } // shift + wheel scrolls sideways
    this.acc = this.acc || { x: 0, y: 0 };
    this.acc.x += dx;
    this.acc.y += dy;
    this.wheeling = true;
    clearTimeout(this.wheelTimer);
    this.wheelTimer = setTimeout(() => { this.wheeling = false; this.acc = { x: 0, y: 0 }; }, 160);
    const step = (pos, acc, arr, frozen, max) => {
      // The index of the first scrolled row/column now, and how far each step is
      let i = this.find(frozen + pos, arr);
      let moved = 0;
      while (acc > 0 && i < arr.length - 2) { const size = Math.max(1, arr[i + 1] - arr[i]); if (acc < size * 0.5 && moved) break; if (acc < size * 0.5) break; acc -= size; i++; moved++; }
      while (acc < 0 && i > 0) { const size = Math.max(1, arr[i] - arr[i - 1]); if (-acc < size * 0.5) break; acc += size; i--; moved++; }
      return { target: Math.max(0, Math.min(max, arr[i] - frozen)), acc, moved };
    };
    const sc = this.scroller;
    const maxY = sc.scrollHeight - sc.clientHeight, maxX = sc.scrollWidth - sc.clientWidth;
    if (Math.abs(this.acc.y) >= 1) {
      const r = step(this.sy, this.acc.y, this.rowPos, this.frozenH, maxY);
      if (r.moved) { this.acc.y = r.acc; sc.scrollTop = r.target; }
    }
    if (Math.abs(this.acc.x) >= 1) {
      const c = step(this.sx, this.acc.x, this.colPos, this.frozenW, maxX);
      if (c.moved) { this.acc.x = c.acc; sc.scrollLeft = c.target; }
    }
  }
  // Line the scroll position up with the nearest row and column edges
  snap() {
    const sc = this.scroller;
    const near = (pos, arr, frozen) => {
      const i = this.find(frozen + pos, arr);
      const a = arr[i] - frozen, b = (arr[i + 1] ?? arr[i]) - frozen;
      return pos - a <= b - pos ? a : b;
    };
    const y = near(this.sy, this.rowPos, this.frozenH), x = near(this.sx, this.colPos, this.frozenW);
    if (Math.abs(y - this.sy) >= 1 && y <= sc.scrollHeight - sc.clientHeight) sc.scrollTop = y;
    if (Math.abs(x - this.sx) >= 1 && x <= sc.scrollWidth - sc.clientWidth) sc.scrollLeft = x;
  }
  get sx() { return this.scroller.scrollLeft; }
  get sy() { return this.scroller.scrollTop; }
  // Index whose start is ≤ pos (binary search on prefix sums)
  find(pos, arr) {
    let lo = 0, hi = arr.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (arr[mid] <= pos) lo = mid; else hi = mid - 1;
    }
    return lo;
  }
  // Screen x of a column's left edge (accounting for frozen columns and scroll)
  x(c) { return this.hw + (c < this.fc ? this.colPos[c] : this.colPos[c] - this.sx); }
  y(r) { return this.hh + (r < this.fr ? this.rowPos[r] : this.rowPos[r] - this.sy); }
  cellRect(r, c, { merged = true } = {}) {
    let r2 = r, c2 = c;
    if (merged) {
      const m = this.mergeAt(r, c);
      if (m) { r = m.r1; c = m.c1; r2 = m.r2; c2 = m.c2; }
    }
    return { x: this.x(c), y: this.y(r), w: this.colPos[c2 + 1] - this.colPos[c], h: this.rowPos[r2 + 1] - this.rowPos[r] };
  }
  // The cell under a screen point (or a header): { r, c, area: "cell" | "col" | "row" | "corner" }
  hit(px, py) {
    const area = px < this.hw && py < this.hh ? "corner" : py < this.hh ? "col" : px < this.hw ? "row" : "cell";
    const gx = px - this.hw, gy = py - this.hh;
    const cx = gx < this.frozenW ? gx : gx + this.sx;
    const cy = gy < this.frozenH ? gy : gy + this.sy;
    const c = Math.max(0, Math.min(this.colPos.length - 2, this.find(Math.max(0, cx), this.colPos)));
    const r = Math.max(0, Math.min(this.rowPos.length - 2, this.find(Math.max(0, cy), this.rowPos)));
    return { r, c, area };
  }
  merges() { return this.view.merges(); }
  mergeAt(r, c) { return this.view.merges().find((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2) || null; }
  // Grow a range so it fully contains every merge it touches
  expand(sel) {
    let { r1, c1, r2, c2 } = sel;
    let changed = true;
    while (changed) {
      changed = false;
      for (const m of this.merges()) {
        if (m.r2 < r1 || m.r1 > r2 || m.c2 < c1 || m.c1 > c2) continue;
        if (m.r1 < r1) { r1 = m.r1; changed = true; }
        if (m.c1 < c1) { c1 = m.c1; changed = true; }
        if (m.r2 > r2) { r2 = m.r2; changed = true; }
        if (m.c2 > c2) { c2 = m.c2; changed = true; }
      }
    }
    return { ...sel, r1, c1, r2, c2 };
  }
  visible() {
    const c0 = this.find(this.frozenW + this.sx, this.colPos);
    const r0 = this.find(this.frozenH + this.sy, this.rowPos);
    const c1 = this.find(Math.min(this.colPos[this.colPos.length - 1] - 0.5, this.frozenW + this.sx + this.w - this.hw), this.colPos);
    const r1 = this.find(Math.min(this.rowPos[this.rowPos.length - 1] - 0.5, this.frozenH + this.sy + this.h - this.hh), this.rowPos);
    return { r0: Math.max(r0, this.fr), r1, c0: Math.max(c0, this.fc), c1 };
  }
  // Scroll so a cell is visible
  reveal(r, c) {
    const rect = this.cellRect(r, c);
    const left = this.hw + this.frozenW, top = this.hh + this.frozenH;
    // Always to a row/column edge: up or left, the cell becomes the first one; down or right, the scroll goes
    // to the first edge that shows the whole cell
    const ceilEdge = (pos, arr, frozen) => { const i = this.find(frozen + pos, arr); return arr[i] - frozen < pos ? arr[i + 1] - frozen : arr[i] - frozen; };
    if (c >= this.fc) {
      if (rect.x < left) this.scroller.scrollLeft = this.colPos[c] - this.frozenW;
      else if (rect.x + rect.w > this.w - 14) this.scroller.scrollLeft = ceilEdge(this.sx + rect.x + rect.w - this.w + 14, this.colPos, this.frozenW);
    }
    if (r >= this.fr) {
      if (rect.y < top) this.scroller.scrollTop = this.rowPos[r] - this.frozenH;
      else if (rect.y + rect.h > this.h - 14) this.scroller.scrollTop = ceilEdge(this.sy + rect.y + rect.h - this.h + 14, this.rowPos, this.frozenH);
    }
  }

  // ---------- drawing ----------
  draw() {
    if (this.pending) return;
    this.pending = requestAnimationFrame(() => {
      this.pending = null;
      try { this.paint(); } catch (e) { console.error(e); }
      if (this.on.drawn) this.on.drawn();
    });
  }
  font(style, z = this.zoom) {
    const size = pxSize(style) * z;
    const family = (style && style.ff) || "var(--sg-font)";
    const fam = family === "var(--sg-font)" ? getComputedStyle(this.host).getPropertyValue("--sg-font").trim() || "Geist, Arial, sans-serif" : `${family}, Arial, sans-serif`;
    return `${style && style.i ? "italic " : ""}${style && style.b ? "700 " : "400 "}${size.toFixed(1)}px ${fam}`;
  }
  textWidth(text, font) {
    const k = font + "\u0000" + text;
    let w = this.measureCache.get(k);
    if (w === undefined) {
      this.ctx.font = font;
      w = this.ctx.measureText(text).width;
      if (this.measureCache.size > 5000) this.measureCache.clear();
      this.measureCache.set(k, w);
    }
    return w;
  }
  paint() {
    const ctx = this.ctx;
    const C = this.colors;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, this.w, this.h);
    const vis = this.visible();
    const panes = [
      { r0: vis.r0, r1: vis.r1, c0: vis.c0, c1: vis.c1, x: this.hw + this.frozenW, y: this.hh + this.frozenH },
    ];
    if (this.fr) panes.push({ r0: 0, r1: this.fr - 1, c0: vis.c0, c1: vis.c1, x: this.hw + this.frozenW, y: this.hh });
    if (this.fc) panes.push({ r0: vis.r0, r1: vis.r1, c0: 0, c1: this.fc - 1, x: this.hw, y: this.hh + this.frozenH });
    if (this.fr && this.fc) panes.push({ r0: 0, r1: this.fr - 1, c0: 0, c1: this.fc - 1, x: this.hw, y: this.hh });
    for (const p of panes) {
      ctx.save();
      ctx.beginPath();
      const right = p.c0 < this.fc ? this.hw + this.frozenW : this.w;
      const bottom = p.r0 < this.fr ? this.hh + this.frozenH : this.h;
      ctx.rect(p.x, p.y, right - p.x, bottom - p.y);
      ctx.clip();
      this.paintCells(p.r0, p.r1, p.c0, p.c1);
      this.paintOverlays(p.r0, p.r1, p.c0, p.c1);
      ctx.restore();
    }
    // Frozen-pane dividers
    ctx.fillStyle = C.headLine;
    if (this.fr) ctx.fillRect(0, this.hh + this.frozenH - 1, this.w, 2);
    if (this.fc) ctx.fillRect(this.hw + this.frozenW - 1, 0, 2, this.h);
    this.paintHeaders(vis);
    this.placeOverlays();
  }

  paintCells(r0, r1, c0, c1) {
    const ctx = this.ctx;
    const C = this.colors;
    const z = this.zoom;
    // Gridlines
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = c0; c <= c1 + 1; c++) { const x = Math.round(this.x(c)) + 0.5; ctx.moveTo(x, this.y(r0)); ctx.lineTo(x, this.y(r1 + 1)); }
    for (let r = r0; r <= r1 + 1; r++) { const y = Math.round(this.y(r)) + 0.5; ctx.moveTo(this.x(c0), y); ctx.lineTo(this.x(c1 + 1), y); }
    ctx.stroke();
    const merges = this.merges();
    const drawn = new Set();
    // Fills, rule colours and data bars first (merged cells as one block)
    const cellsToText = [];
    for (let r = r0; r <= r1; r++) {
      if (this.rowPos[r + 1] === this.rowPos[r]) continue;
      for (let c = c0; c <= c1; c++) {
        if (this.colPos[c + 1] === this.colPos[c]) continue;
        let m = null;
        for (const mg of merges) if (r >= mg.r1 && r <= mg.r2 && c >= mg.c1 && c <= mg.c2) { m = mg; break; }
        if (m) {
          const k = `${m.r1}:${m.c1}`;
          if (drawn.has(k)) continue;
          drawn.add(k);
          const cell = this.view.cell(m.r1, m.c1);
          const rect = { x: this.x(m.c1), y: this.y(m.r1), w: this.colPos[m.c2 + 1] - this.colPos[m.c1], h: this.rowPos[m.r2 + 1] - this.rowPos[m.r1] };
          ctx.fillStyle = (cell && cell.bg) || C.bg;
          ctx.fillRect(rect.x + 1, rect.y + 1, rect.w - 1, rect.h - 1);
          if (cell) cellsToText.push([m.r1, m.c1, cell, rect, true]);
          continue;
        }
        const cell = this.view.cell(r, c);
        if (!cell) continue;
        const rect = { x: this.x(c), y: this.y(r), w: this.colPos[c + 1] - this.colPos[c], h: this.rowPos[r + 1] - this.rowPos[r] };
        if (cell.bg) { ctx.fillStyle = cell.bg; ctx.fillRect(rect.x + 1, rect.y + 1, rect.w - 1, rect.h - 1); }
        if (cell.bar) {
          ctx.fillStyle = cell.bar.color;
          ctx.globalAlpha = 0.45;
          ctx.fillRect(rect.x + 2, rect.y + 3, Math.max(0, (rect.w - 4) * cell.bar.pct), rect.h - 6);
          ctx.globalAlpha = 1;
        }
        cellsToText.push([r, c, cell, rect, false]);
      }
    }
    // Text (overflowing into empty neighbours on the right, like Excel)
    for (const [r, c, cell, rect, merged] of cellsToText) {
      if (cell.text === "" || cell.text === undefined || cell.text === null) { this.paintCellExtras(cell, rect); continue; }
      const style = cell.style || {};
      const font = this.font(style);
      ctx.font = font;
      // On a fill without its own text colour, the text is dark or light to stay readable (light fills in dark mode)
      ctx.fillStyle = cell.color || style.fc || (cell.error ? "#c5221f" : cell.bg ? inkOn(cell.bg, C.ink) : C.ink);
      let text = String(cell.text);
      const align = style.ha || cell.align || "left";
      const valign = style.va || "bottom";
      const lineH = pxSize(style) * 1.25 * z;
      let avail = rect.w - PAD * 2 * z - (style.indent || 0) * 10 * z;
      let clipW = rect.w;
      if (style.wrap) {
        const lines = this.wrapLines(text, font, avail);
        const total = lines.length * lineH;
        let ty = valign === "top" ? rect.y + PAD * z : valign === "middle" ? rect.y + (rect.h - total) / 2 : rect.y + rect.h - total - PAD * z * 0.5;
        ctx.save();
        ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.w, rect.h); ctx.clip();
        ctx.textBaseline = "top";
        for (const line of lines) { this.fillAligned(line, rect, align, ty + lineH * 0.12, font, style); ty += lineH; }
        ctx.restore();
        this.paintCellExtras(cell, rect);
        continue;
      }
      const tw = this.textWidth(text, font);
      if (tw > avail && !merged) {
        if (cell.numeric && cell.general && typeof cell.value === "number") {
          // Like Excel's General format: fewer decimal places until it fits, then #
          let fit = null;
          for (let d = 10; d >= 1 && !fit; d--) {
            const v = Number(cell.value.toPrecision(d));
            const t = Math.abs(v) >= 1e11 || (v !== 0 && Math.abs(v) < 1e-4) ? v.toExponential(Math.max(0, d - 1)).replace("e", "E") : String(v);
            if (this.textWidth(t, font) <= avail) fit = t;
          }
          text = fit || "#".repeat(Math.max(1, Math.floor(avail / this.textWidth("#", font))));
        } else if (cell.numeric) {
          text = "#".repeat(Math.max(1, Math.floor(avail / this.textWidth("#", font))));
        } else if (align === "left") {
          // Spill text across empty cells to the right
          let c2 = c + 1, w = rect.w;
          const lastCol = this.colPos.length - 2;
          while (w - PAD * 2 * z < tw && c2 <= lastCol && !this.view.cell(r, c2)?.text && !this.mergeAt(r, c2)) { w += this.colPos[c2 + 1] - this.colPos[c2]; c2++; }
          clipW = w;
        }
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(rect.x + 1, rect.y, clipW - 1, rect.h);
      ctx.clip();
      ctx.textBaseline = "alphabetic";
      const size = pxSize(style) * z;
      const baseline = valign === "top" ? rect.y + PAD * z + size : valign === "middle" ? rect.y + rect.h / 2 + size * 0.36 : rect.y + rect.h - PAD * z - 1;
      this.fillAligned(text.split("\n")[0], { ...rect, w: align === "left" ? clipW : rect.w }, align, baseline, font, style);
      ctx.restore();
      this.paintCellExtras(cell, rect);
    }
    // Borders last, so neighbours' fills don't cover them
    for (const [, , cell, rect] of cellsToText) if (cell.style && cell.style.bd) this.paintBorders(cell.style.bd, rect);
  }
  fillAligned(text, rect, align, y, font, style) {
    const ctx = this.ctx;
    const z = this.zoom;
    const w = this.textWidth(text, font);
    const indent = (style.indent || 0) * 10 * z;
    const x = align === "right" ? rect.x + rect.w - PAD * z - w - indent : align === "center" ? rect.x + (rect.w - w) / 2 : rect.x + PAD * z + indent;
    ctx.fillText(text, x, y);
    if (style.u || style.s) {
      const size = pxSize(style) * z;
      ctx.fillRect(x, style.u ? y + 2 * z : y - size * 0.3, w, Math.max(1, z));
    }
  }
  wrapLines(text, font, width) {
    const out = [];
    for (const para of String(text).split("\n")) {
      let line = "";
      for (const word of para.split(/(\s+)/)) {
        const next = line + word;
        if (line && this.textWidth(next.trimEnd(), font) > width) { out.push(line.trimEnd()); line = word.trimStart(); }
        else line = next;
      }
      out.push(line);
    }
    return out;
  }
  paintBorders(bd, rect) {
    const ctx = this.ctx;
    const side = (spec, x1, y1, x2, y2) => {
      if (!spec) return;
      const [weight, color] = String(spec).split(" ");
      ctx.strokeStyle = color || this.colors.ink;
      ctx.lineWidth = weight === "thick" ? 3 : weight === "medium" ? 2 : 1;
      ctx.setLineDash(weight === "dashed" ? [4, 3] : weight === "dotted" ? [1, 2] : []);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.setLineDash([]);
    };
    const x = Math.round(rect.x) + 0.5, y = Math.round(rect.y) + 0.5, x2 = Math.round(rect.x + rect.w) + 0.5, y2 = Math.round(rect.y + rect.h) + 0.5;
    side(bd.t, x, y, x2, y); side(bd.b, x, y2, x2, y2); side(bd.l, x, y, x, y2); side(bd.r, x2, y, x2, y2);
  }
  paintCellExtras(cell, rect) {
    const ctx = this.ctx;
    if (cell.note) {
      ctx.fillStyle = "#f9ab00";
      ctx.beginPath(); ctx.moveTo(rect.x + rect.w - 7, rect.y + 1); ctx.lineTo(rect.x + rect.w, rect.y + 1); ctx.lineTo(rect.x + rect.w, rect.y + 8); ctx.fill();
    }
    if (cell.invalid) {
      ctx.fillStyle = "#d93025";
      ctx.beginPath(); ctx.moveTo(rect.x + 1, rect.y + 1); ctx.lineTo(rect.x + 7, rect.y + 1); ctx.lineTo(rect.x + 1, rect.y + 7); ctx.fill();
    }
  }

  paintOverlays(r0, r1, c0, c1) {
    const ctx = this.ctx;
    const C = this.colors;
    const z = this.zoom;
    // Filter buttons on the filter's header row
    const f = this.view.filter();
    if (f && f.range) {
      const rg = parseRange(f.range);
      if (rg && rg.r1 >= r0 && rg.r1 <= r1) {
        for (let c = Math.max(rg.c1, c0); c <= Math.min(rg.c2, c1); c++) {
          const rect = this.cellRect(rg.r1, c, { merged: false });
          const s = 16 * z;
          const bx = rect.x + rect.w - s - 3, by = rect.y + (rect.h - s) / 2;
          ctx.fillStyle = f.active.has(c) ? C.accent : this.dark ? "#2a2a2a" : "#f1f1f1";
          ctx.fillRect(bx, by, s, s);
          ctx.fillStyle = f.active.has(c) ? "#fff" : C.muted;
          ctx.beginPath();
          if (f.active.has(c)) { ctx.moveTo(bx + 4 * z, by + 4 * z); ctx.lineTo(bx + s - 4 * z, by + 4 * z); ctx.lineTo(bx + s / 2 + 1, by + s / 2); ctx.lineTo(bx + s / 2 + 1, by + s - 4 * z); ctx.lineTo(bx + s / 2 - 1, by + s - 5 * z); ctx.lineTo(bx + s / 2 - 1, by + s / 2); }
          else { ctx.moveTo(bx + 4 * z, by + 6 * z); ctx.lineTo(bx + s - 4 * z, by + 6 * z); ctx.lineTo(bx + s / 2, by + s - 5 * z); }
          ctx.fill();
        }
      }
    }
    // List validation arrow on the active cell
    const active = this.view.cell(this.sel.ar, this.sel.ac);
    if (active && active.list && !this.editing) {
      const rect = this.cellRect(this.sel.ar, this.sel.ac);
      const s = 14 * z;
      ctx.fillStyle = C.muted;
      ctx.beginPath();
      ctx.moveTo(rect.x + rect.w - s, rect.y + rect.h / 2 - 2); ctx.lineTo(rect.x + rect.w - 4, rect.y + rect.h / 2 - 2); ctx.lineTo(rect.x + rect.w - s / 2 - 2, rect.y + rect.h / 2 + 3);
      ctx.fill();
    }
    // Spill outline of the active cell's dynamic array
    const spill = this.view.spill(this.sel.ar, this.sel.ac);
    if (spill) {
      const a = this.cellRect(spill.r1, spill.c1, { merged: false });
      const b = this.cellRect(spill.r2, spill.c2, { merged: false });
      ctx.strokeStyle = "#2a78d6";
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1;
      ctx.strokeRect(a.x + 0.5, a.y + 0.5, b.x + b.w - a.x, b.y + b.h - a.y);
      ctx.setLineDash([]);
    }
    // Other people's selections
    for (const p of this.view.remote()) {
      if (!p.sel) continue;
      const a = this.cellRect(p.sel.r1, p.sel.c1, { merged: false });
      const b = this.cellRect(p.sel.r2, p.sel.c2, { merged: false });
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2;
      ctx.strokeRect(a.x + 1, a.y + 1, b.x + b.w - a.x - 1, b.y + b.h - a.y - 1);
      ctx.font = `600 ${11 * Math.max(1, z)}px Geist, Arial, sans-serif`;
      const label = p.name.split(" ")[0];
      const lw = this.textWidth(label, ctx.font) + 8;
      ctx.fillStyle = p.color;
      ctx.fillRect(b.x + b.w - lw, a.y - 15, lw, 15);
      ctx.fillStyle = "#fff";
      ctx.textBaseline = "middle";
      ctx.fillText(label, b.x + b.w - lw + 4, a.y - 7.5);
    }
    // References inside the formula being typed
    this.refs.forEach((rf, i) => {
      if (rf.sheet && !rf.here) return;
      const a = this.cellRect(rf.r1, rf.c1, { merged: false });
      const b = this.cellRect(rf.r2, rf.c2, { merged: false });
      const color = REF_COLORS[i % REF_COLORS.length];
      ctx.fillStyle = color + "14";
      ctx.fillRect(a.x, a.y, b.x + b.w - a.x, b.y + b.h - a.y);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash(rf.pointing ? [5, 3] : []);
      ctx.strokeRect(a.x + 1, a.y + 1, b.x + b.w - a.x - 1, b.y + b.h - a.y - 1);
      ctx.setLineDash([]);
    });
    // The copied range
    if (this.marquee) {
      const a = this.cellRect(this.marquee.r1, this.marquee.c1, { merged: false });
      const b = this.cellRect(this.marquee.r2, this.marquee.c2, { merged: false });
      ctx.strokeStyle = C.accent;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.lineDashOffset = -((Date.now() / 60) % 9);
      ctx.strokeRect(a.x + 1, a.y + 1, b.x + b.w - a.x - 1, b.y + b.h - a.y - 1);
      ctx.setLineDash([]);
      clearTimeout(this.marqueeTimer);
      this.marqueeTimer = setTimeout(() => this.draw(), 60);
    }
    // Selection
    const s = this.expand(this.sel);
    const a = this.cellRect(s.r1, s.c1, { merged: false });
    const b = this.cellRect(s.r2, s.c2, { merged: false });
    const sx = a.x, sy = a.y, sw = b.x + b.w - a.x, sh = b.y + b.h - a.y;
    if (s.r1 !== s.r2 || s.c1 !== s.c2) {
      ctx.fillStyle = C.selFill;
      ctx.fillRect(sx, sy, sw, sh);
      const act = this.cellRect(s.ar, s.ac);
      ctx.fillStyle = C.bg;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(act.x + 1, act.y + 1, act.w - 1, act.h - 1);
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = C.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(sx + 1, sy + 1, sw - 1, sh - 1);
    if (s.r1 !== s.r2 || s.c1 !== s.c2) {
      const act = this.cellRect(s.ar, s.ac);
      ctx.lineWidth = 1;
      ctx.strokeRect(act.x + 1.5, act.y + 1.5, act.w - 2, act.h - 2);
    }
    if (!this.editing && !this.on.readOnly?.()) {
      ctx.fillStyle = C.accent;
      ctx.fillRect(sx + sw - FILL / 2 - 0.5, sy + sh - FILL / 2 - 0.5, FILL, FILL);
      ctx.strokeStyle = C.bg;
      ctx.lineWidth = 1;
      ctx.strokeRect(sx + sw - FILL / 2 - 0.5, sy + sh - FILL / 2 - 0.5, FILL, FILL);
    }
    // Fill-handle drag preview
    if (this.fillPreview) {
      const p = this.fillPreview;
      const pa = this.cellRect(p.r1, p.c1, { merged: false });
      const pb = this.cellRect(p.r2, p.c2, { merged: false });
      ctx.strokeStyle = C.muted;
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1;
      ctx.strokeRect(pa.x + 0.5, pa.y + 0.5, pb.x + pb.w - pa.x, pb.y + pb.h - pa.y);
      ctx.setLineDash([]);
    }
  }

  paintHeaders(vis) {
    const ctx = this.ctx;
    const C = this.colors;
    const z = this.zoom;
    const s = this.expand(this.sel);
    ctx.font = `500 ${11.5 * Math.max(0.85, z)}px Geist, Arial, sans-serif`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    // Column letters
    ctx.fillStyle = C.head;
    ctx.fillRect(0, 0, this.w, this.hh);
    const cols = [...(this.fc ? Array.from({ length: this.fc }, (_, i) => i) : []), ...Array.from({ length: vis.c1 - vis.c0 + 1 }, (_, i) => vis.c0 + i)];
    for (const c of cols) {
      const x = this.x(c), w = this.colPos[c + 1] - this.colPos[c];
      if (c >= this.fc && x < this.hw + this.frozenW - 1) continue;
      const on = c >= s.c1 && c <= s.c2;
      if (on) { ctx.fillStyle = this.sel.whole === "col" ? C.accent : C.headOn; ctx.fillRect(x, 0, w, this.hh); }
      if (w > 0) {
        ctx.fillStyle = on && this.sel.whole === "col" ? "#fff" : on ? C.accent : C.headInk;
        ctx.fillText(colName(c), x + w / 2, this.hh / 2 + 0.5);
      }
      ctx.fillStyle = C.headLine;
      ctx.fillRect(Math.round(x + w), 0, 1, this.hh);
      if (w === 0) { ctx.fillStyle = C.muted; ctx.fillRect(Math.round(x) - 1, 3, 3, this.hh - 6); }
    }
    // Row numbers
    ctx.fillStyle = C.head;
    ctx.fillRect(0, this.hh, this.hw, this.h - this.hh);
    const rows = [...(this.fr ? Array.from({ length: this.fr }, (_, i) => i) : []), ...Array.from({ length: vis.r1 - vis.r0 + 1 }, (_, i) => vis.r0 + i)];
    for (const r of rows) {
      const y = this.y(r), h = this.rowPos[r + 1] - this.rowPos[r];
      if (r >= this.fr && y < this.hh + this.frozenH - 1) continue;
      const on = r >= s.r1 && r <= s.r2;
      if (on) { ctx.fillStyle = this.sel.whole === "row" ? C.accent : C.headOn; ctx.fillRect(0, y, this.hw, h); }
      if (h > 0) {
        ctx.fillStyle = on && this.sel.whole === "row" ? "#fff" : on ? C.accent : C.headInk;
        ctx.fillText(String(r + 1), this.hw / 2, y + h / 2 + 0.5);
      }
      ctx.fillStyle = C.headLine;
      ctx.fillRect(0, Math.round(y + h), this.hw, 1);
      if (h === 0) { ctx.fillStyle = C.muted; ctx.fillRect(3, Math.round(y) - 1, this.hw - 6, 3); }
    }
    ctx.fillStyle = C.head;
    ctx.fillRect(0, 0, this.hw, this.hh);
    ctx.fillStyle = C.headLine;
    ctx.fillRect(0, this.hh - 1, this.w, 1);
    ctx.fillRect(this.hw - 1, 0, 1, this.h);
    // Select-all triangle
    ctx.fillStyle = C.muted;
    ctx.beginPath(); ctx.moveTo(this.hw - 5, this.hh - 5); ctx.lineTo(this.hw - 5, this.hh - 14); ctx.lineTo(this.hw - 14, this.hh - 5); ctx.fill();
    ctx.textAlign = "start";
  }

  // Charts and other DOM items live in the overlay, positioned in sheet coordinates
  placeOverlays() {
    if (this.on.placeOverlays) this.on.placeOverlays();
  }
  // Screen position of a point anchored to a cell (for charts): { x, y } relative to the grid host
  anchorPoint(anchor) {
    const rect = this.cellRect(anchor.r, anchor.c, { merged: false });
    return { x: rect.x + (anchor.dx || 0) * this.zoom, y: rect.y + (anchor.dy || 0) * this.zoom };
  }
  // The cell (with offset) under a screen point, for dropping charts
  anchorAt(px, py) {
    const h = this.hit(Math.max(this.hw, px), Math.max(this.hh, py));
    const rect = this.cellRect(h.r, h.c, { merged: false });
    return { r: h.r, c: h.c, dx: Math.round((px - rect.x) / this.zoom), dy: Math.round((py - rect.y) / this.zoom) };
  }
  // Is a screen point inside the scrolling body (not headers)?
  bodyClip() { return { x: this.hw, y: this.hh, w: this.w - this.hw, h: this.h - this.hh }; }

  // ---------- selection ----------
  select(sel, { reveal = true, silent = false } = {}) {
    const cols = this.colPos.length - 2, rows = this.rowPos.length - 2;
    const clamp = (v, max) => Math.max(0, Math.min(max, v));
    this.sel = {
      r1: clamp(Math.min(sel.r1, sel.r2), rows), r2: clamp(Math.max(sel.r1, sel.r2), rows),
      c1: clamp(Math.min(sel.c1, sel.c2), cols), c2: clamp(Math.max(sel.c1, sel.c2), cols),
      ar: clamp(sel.ar ?? sel.r1, rows), ac: clamp(sel.ac ?? sel.c1, cols), whole: sel.whole || null,
    };
    // focusR/focusC: the corner that moved (shift+arrows), so it's the one kept in view
    if (reveal) this.reveal(sel.focusR ?? this.sel.ar, sel.focusC ?? this.sel.ac);
    this.draw();
    if (!silent && this.on.select) this.on.select(this.sel);
  }

  // ---------- pointer interactions ----------
  bind() {
    const sc = this.scroller;
    sc.addEventListener("scroll", () => { this.draw(); if (this.on.scroll) this.on.scroll(); });
    sc.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) { this.on.zoom?.(Math.round((this.zoom - Math.sign(e.deltaY) * 0.1) * 10) / 10); return; }
      this.wheel(e);
    }, { passive: false });
    // Dragging the scrollbar moves by pixels; when it stops, settle on a row and column edge
    const settle = () => { if (!this.wheeling) this.snap(); };
    if ("onscrollend" in sc) sc.addEventListener("scrollend", settle);
    else sc.addEventListener("scroll", () => { clearTimeout(this.settleTimer); this.settleTimer = setTimeout(settle, 140); });
    sc.addEventListener("pointerdown", (e) => this.down(e));
    // Clicking cells mustn't move keyboard focus onto the scroller (typing goes to the editor's own input);
    // the scrollbars themselves keep their normal behaviour
    sc.addEventListener("mousedown", (e) => {
      const p = this.point(e);
      if (p.x <= sc.clientWidth && p.y <= sc.clientHeight) e.preventDefault();
    });
    sc.addEventListener("pointermove", (e) => this.move(e));
    sc.addEventListener("pointerup", (e) => this.up(e));
    sc.addEventListener("pointerleave", () => { if (!this.drag) this.on.hover?.(null); });
    sc.addEventListener("pointercancel", (e) => this.up(e));
    sc.addEventListener("dblclick", (e) => this.dbl(e));
    sc.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const p = this.point(e);
      const h = this.hit(p.x, p.y);
      // Right-clicking outside the selection selects what was clicked
      const s = this.sel;
      const inside = h.r >= s.r1 && h.r <= s.r2 && h.c >= s.c1 && h.c <= s.c2;
      if (!inside || (h.area === "col" && s.whole !== "col") || (h.area === "row" && s.whole !== "row")) {
        if (h.area === "col") this.select({ r1: 0, r2: this.rowPos.length - 2, c1: h.c, c2: h.c, ar: 0, ac: h.c, whole: "col" }, { reveal: false });
        else if (h.area === "row") this.select({ r1: h.r, r2: h.r, c1: 0, c2: this.colPos.length - 2, ar: h.r, ac: 0, whole: "row" }, { reveal: false });
        else if (h.area === "cell") this.select({ r1: h.r, r2: h.r, c1: h.c, c2: h.c }, { reveal: false });
      }
      if (this.on.contextmenu) this.on.contextmenu({ x: e.clientX, y: e.clientY, area: h.area, r: h.r, c: h.c });
    });
  }
  point(e) {
    const r = this.host.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  // Near a column or row boundary in the headers (to resize): { axis, index } or null
  boundary(p) {
    if (p.y < this.hh && p.x > this.hw) {
      const h = this.hit(p.x, p.y);
      const right = this.x(h.c) + this.colPos[h.c + 1] - this.colPos[h.c];
      if (Math.abs(p.x - right) <= 4) return { axis: "col", index: h.c };
      if (Math.abs(p.x - this.x(h.c)) <= 4 && h.c > 0) return { axis: "col", index: h.c - 1 };
    }
    if (p.x < this.hw && p.y > this.hh) {
      const h = this.hit(p.x, p.y);
      const bottom = this.y(h.r) + this.rowPos[h.r + 1] - this.rowPos[h.r];
      if (Math.abs(p.y - bottom) <= 3) return { axis: "row", index: h.r };
      if (Math.abs(p.y - this.y(h.r)) <= 3 && h.r > 0) return { axis: "row", index: h.r - 1 };
    }
    return null;
  }
  onFillHandle(p) {
    if (this.editing || this.on.readOnly?.()) return false;
    const s = this.expand(this.sel);
    const b = this.cellRect(s.r2, s.c2, { merged: false });
    return Math.abs(p.x - (b.x + b.w)) <= 6 && Math.abs(p.y - (b.y + b.h)) <= 6;
  }
  down(e) {
    if (e.button === 2) return;
    const p = this.point(e);
    // Scrollbars belong to the scroller
    if (p.x > this.scroller.clientWidth || p.y > this.scroller.clientHeight) return;
    this.scroller.setPointerCapture(e.pointerId);
    const bd = this.boundary(p);
    if (bd) {
      const size = bd.axis === "col" ? this.colPos[bd.index + 1] - this.colPos[bd.index] : this.rowPos[bd.index + 1] - this.rowPos[bd.index];
      this.drag = { kind: "resize", ...bd, start: bd.axis === "col" ? p.x : p.y, size };
      return;
    }
    if (this.onFillHandle(p)) { this.drag = { kind: "fill" }; return; }
    const h = this.hit(p.x, p.y);
    // Filter button
    const f = this.view.filter();
    if (f && h.area === "cell") {
      const rg = parseRange(f.range);
      if (rg && h.r === rg.r1 && h.c >= rg.c1 && h.c <= rg.c2) {
        const rect = this.cellRect(h.r, h.c, { merged: false });
        if (p.x >= rect.x + rect.w - 22 * this.zoom) { this.on.filterButton?.(h.c, { left: rect.x + rect.w - 22, top: rect.y + rect.h, hostRect: this.host.getBoundingClientRect() }); return; }
      }
    }
    // List validation arrow
    if (h.area === "cell" && h.r === this.sel.ar && h.c === this.sel.ac) {
      const cell = this.view.cell(h.r, h.c);
      const rect = this.cellRect(h.r, h.c);
      if (cell && cell.list && p.x >= rect.x + rect.w - 18 * this.zoom) { this.on.listButton?.(h.r, h.c, rect); return; }
    }
    // Pointing at cells while typing a formula
    if (this.editing && this.on.pointing?.() && h.area === "cell") {
      this.drag = { kind: "point", r: h.r, c: h.c };
      this.on.point({ r1: h.r, c1: h.c, r2: h.r, c2: h.c }, false);
      return;
    }
    if (this.editing && this.on.commit) this.on.commit();
    const rows = this.rowPos.length - 2, cols = this.colPos.length - 2;
    if (h.area === "corner") { this.select({ r1: 0, c1: 0, r2: rows, c2: cols, ar: this.sel.ar, ac: this.sel.ac, whole: "all" }, { reveal: false }); return; }
    if (h.area === "col") {
      const c1 = e.shiftKey ? this.sel.ac : h.c;
      this.select({ r1: 0, r2: rows, c1: Math.min(c1, h.c), c2: Math.max(c1, h.c), ar: this.sel.ar >= 0 ? 0 : 0, ac: e.shiftKey ? this.sel.ac : h.c, whole: "col" }, { reveal: false });
      this.drag = { kind: "cols", from: c1 };
      return;
    }
    if (h.area === "row") {
      const r1 = e.shiftKey ? this.sel.ar : h.r;
      this.select({ r1: Math.min(r1, h.r), r2: Math.max(r1, h.r), c1: 0, c2: cols, ar: e.shiftKey ? this.sel.ar : h.r, ac: 0, whole: "row" }, { reveal: false });
      this.drag = { kind: "rows", from: r1 };
      return;
    }
    if (e.shiftKey) this.select({ r1: this.sel.ar, c1: this.sel.ac, r2: h.r, c2: h.c, ar: this.sel.ar, ac: this.sel.ac }, { reveal: false });
    else this.select({ r1: h.r, c1: h.c, r2: h.r, c2: h.c }, { reveal: false });
    this.drag = { kind: "cells", r: this.sel.ar, c: this.sel.ac };
    if (this.on.focus) this.on.focus();
  }
  move(e) {
    const p = this.point(e);
    if (!this.drag) {
      const bd = this.boundary(p);
      this.scroller.style.cursor = bd ? (bd.axis === "col" ? "col-resize" : "row-resize") : this.onFillHandle(p) ? "crosshair" : p.x < this.hw || p.y < this.hh ? "default" : "cell";
      this.on.hover?.(p.x < this.hw || p.y < this.hh || e.pointerType === "touch" ? null : this.hit(p.x, p.y), e);
      return;
    }
    this.autoScroll(p);
    const h = this.hit(p.x, p.y);
    const d = this.drag;
    if (d.kind === "resize") {
      const pos = d.axis === "col" ? p.x : p.y;
      d.next = Math.max(d.axis === "col" ? 16 : 12, (d.size + pos - d.start) / this.zoom);
      this.guide = d;
      this.on.resizePreview?.(d.axis, d.index, d.next);
      return;
    }
    if (d.kind === "point") {
      this.on.point({ r1: Math.min(d.r, h.r), c1: Math.min(d.c, h.c), r2: Math.max(d.r, h.r), c2: Math.max(d.c, h.c) }, true);
      return;
    }
    if (d.kind === "fill") {
      const s = this.expand(this.sel);
      const down = h.r - s.r2, up = s.r1 - h.r, right = h.c - s.c2, left = s.c1 - h.c;
      const best = Math.max(down, up, right, left);
      if (best <= 0) { this.fillPreview = null; this.draw(); return; }
      this.fillPreview = best === down ? { ...s, r2: h.r, dir: "down" } : best === up ? { ...s, r1: h.r, dir: "up" } : best === right ? { ...s, c2: h.c, dir: "right" } : { ...s, c1: h.c, dir: "left" };
      this.draw();
      return;
    }
    const rows = this.rowPos.length - 2, cols = this.colPos.length - 2;
    if (d.kind === "cols") this.select({ r1: 0, r2: rows, c1: Math.min(d.from, h.c), c2: Math.max(d.from, h.c), ar: 0, ac: this.sel.ac, whole: "col" }, { reveal: false });
    else if (d.kind === "rows") this.select({ r1: Math.min(d.from, h.r), r2: Math.max(d.from, h.r), c1: 0, c2: cols, ar: this.sel.ar, ac: 0, whole: "row" }, { reveal: false });
    else if (d.kind === "cells") this.select({ r1: d.r, c1: d.c, r2: h.r, c2: h.c, ar: d.r, ac: d.c }, { reveal: false });
  }
  up() {
    const d = this.drag;
    this.drag = null;
    clearInterval(this.scrollTimer);
    this.scrollTimer = null;
    if (!d) return;
    if (d.kind === "resize" && d.next) this.on.resize?.(d.axis, d.index, Math.round(d.next));
    if (d.kind === "fill" && this.fillPreview) {
      const p = this.fillPreview;
      this.fillPreview = null;
      this.on.fill?.(this.expand(this.sel), p);
    }
    if (d.kind === "point") this.on.pointDone?.();
    this.draw();
  }
  dbl(e) {
    const p = this.point(e);
    if (this.onFillHandle(p)) { this.on.fillDouble?.(); return; }
    const bd = this.boundary(p);
    if (bd) { this.on.autofit?.(bd.axis, bd.index); return; }
    const h = this.hit(p.x, p.y);
    if (h.area === "cell") this.on.dblclick?.(h.r, h.c);
  }
  autoScroll(p) {
    const edge = 24;
    const dx = p.x > this.w - edge ? 20 : p.x < this.hw + edge && this.sx > 0 ? -20 : 0;
    const dy = p.y > this.h - edge ? 20 : p.y < this.hh + edge && this.sy > 0 ? -20 : 0;
    clearInterval(this.scrollTimer);
    this.scrollTimer = null;
    if (dx || dy) this.scrollTimer = setInterval(() => { this.scroller.scrollLeft += dx; this.scroller.scrollTop += dy; }, 30);
  }

  setZoom(z) {
    this.zoom = Math.max(0.5, Math.min(2, z));
    this.measureCache.clear();
    this.layout();
  }

  destroy() {
    this.ro.disconnect();
    cancelAnimationFrame(this.pending);
    this.host.replaceChildren();
  }
}

export { REF_COLORS, a1 };
