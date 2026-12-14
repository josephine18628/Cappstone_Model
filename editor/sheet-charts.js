// Live charts on a sheet: Chart.js drawings anchored to a cell, which move with the grid, update when their data
// changes, and can be dragged, resized and edited by anyone in the document. Chart.js loads the first time a
// sheet with a chart (or a new chart) is shown.
import { parseRange, formatRange } from "../lib/sheets/address.js";
import { display, isError, changeDecimals } from "../lib/sheets/values.js";

// The categorical palette (fixed order, validated for colour-blind separation), light and dark steps
const SERIES = {
  light: ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"],
  dark: ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300", "#9085e9", "#e66767"],
};
export const CHART_TYPES = [
  { id: "column", label: "Column" }, { id: "bar", label: "Bar" }, { id: "line", label: "Line" }, { id: "area", label: "Area" },
  { id: "pie", label: "Pie" }, { id: "doughnut", label: "Doughnut" }, { id: "scatter", label: "Scatter" },
];
// Stored as Chart.js-like types: column = { type: "bar" }, bar = { type: "bar", horizontal: true }
const kindOf = (ch) => (ch.type === "bar" ? (ch.horizontal ? "bar" : "column") : ch.type || "column");
const fromKind = (kind) => (kind === "column" ? { type: "bar", horizontal: false } : kind === "bar" ? { type: "bar", horizontal: true } : { type: kind, horizontal: false });

let ChartLib = null;
async function loadChart() {
  if (!ChartLib) ChartLib = (await import("chart.js/auto")).default;
  return ChartLib;
}

// The values a chart plots, as a grid: areas joined side by side (columns) or one under another (rows)
export function chartData(ch, valueAt, sheetName) {
  const parts = String(ch.range || "").split(",").map((p) => parseRange(p.trim())).filter(Boolean);
  if (!parts.length) return null;
  const read = (rg) => {
    const rows = [];
    const r2 = Math.min(rg.r2, rg.r1 + 2000), c2 = Math.min(rg.c2, rg.c1 + 60);
    for (let r = rg.r1; r <= r2; r++) {
      const row = [];
      for (let c = rg.c1; c <= c2; c++) row.push(valueAt(rg.sheet || sheetName, r, c));
      rows.push(row);
    }
    return rows;
  };
  const byRows = ch.seriesIn === "rows";
  let grid = null;
  for (const rg of parts) {
    let block = read(rg);
    if (byRows) block = block[0].map((_, j) => block.map((row) => row[j]));
    grid = grid ? grid.map((row, i) => row.concat(block[i] || block[0].map(() => null))) : block;
  }
  // Empty rows aren't points (a range like A1:B200 over 10 rows of data, or a blank row inserted in the middle)
  const blank = (row) => row.every((v) => v === null || v === "");
  const headers = ch.headers !== false;
  const head = headers ? grid[0] : null;
  const rows = (headers ? grid.slice(1) : grid).filter((row) => !blank(row));
  const text = (v) => (v === null || v === undefined ? "" : isError(v) ? v.error : display(v.value !== undefined ? v.value : v, v.format).text);
  const num = (v) => (v && typeof v === "object" && "value" in v ? v.value : v);
  const width = grid[0].length;
  // The first column labels the points when it has text (or there's more than one column)
  const labelCol = width > 1 && (ch.type === "scatter" || rows.some((r) => typeof num(r[0]) === "string") || head);
  const first = labelCol ? 1 : 0;
  const labels = rows.map((r, i) => (labelCol ? text(r[0]) : String(i + 1)));
  const series = [];
  for (let j = first; j < width; j++) {
    // A blank column (or row) between the data isn't a series
    if (!(head && text(head[j])) && rows.every((r) => r[j] === null || r[j] === "")) continue;
    series.push({
      name: head ? text(head[j]) || `Series ${series.length + 1}` : `Series ${series.length + 1}`,
      values: rows.map((r) => { const v = num(r[j]); return typeof v === "number" ? v : null; }),
    });
  }
  const xs = labelCol ? rows.map((r) => { const v = num(r[0]); return typeof v === "number" ? v : null; }) : rows.map((_, i) => i + 1);
  return { labels, series, xs, xTitle: head && labelCol ? text(head[0]) : "" };
}

export function mountCharts(ctx) {
  const { grid, wb, calc, h, icon, toast, readOnly, LOCAL } = ctx;
  const els = new Map(); // chart id → { el, canvas, chart, sig }
  let selected = null;
  let timer = null;

  const isDark = () => document.documentElement.getAttribute("data-theme") === "dark";
  const css = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

  // A cell's value plus its number format (so axis labels and tooltips read like the cells)
  function valueAt(sheetName, r, c) {
    const s = wb.sheetByName(sheetName);
    if (!s) return null;
    const v = calc.value(s.id, r, c);
    if (v === null || isError(v)) return v;
    const st = wb.style(s.id, r, c);
    return st && st.nf ? { value: v, format: st.nf } : v;
  }
  function formatOf(ch) {
    // The number format of the first data cell, for the value axis
    const rg = parseRange(String(ch.range || "").split(",").pop().trim());
    if (!rg) return null;
    const s = rg.sheet ? wb.sheetByName(rg.sheet) : { id: ctx.activeId() };
    if (!s) return null;
    const st = wb.style(s.id, rg.r1 + (ch.headers !== false ? 1 : 0), rg.c2);
    return st && st.nf ? st.nf : null;
  }

  function config(ch, data) {
    const Chart = ChartLib;
    const dark = isDark();
    const colors = SERIES[dark ? "dark" : "light"];
    const ink = css("--fu-body", dark ? "#d8d8d8" : "#2d2d2d");
    const muted = css("--fu-muted", "#747474");
    const line = css("--fu-line", dark ? "#333" : "#e6e6e6");
    const surface = css("--fu-surface", dark ? "#1a1a19" : "#fff");
    const kind = kindOf(ch);
    const nf = formatOf(ch);
    const fmt = (v) => (typeof v === "number" ? (nf ? display(v, nf).text : Number(v.toPrecision(12)).toLocaleString()) : v);
    const round = kind === "pie" || kind === "doughnut";
    const series = data.series.slice(0, 8);
    let datasets;
    if (round) {
      const s = series[0] || { name: "", values: [] };
      datasets = [{ label: s.name, data: s.values, backgroundColor: data.labels.map((_, i) => colors[i % colors.length]), borderColor: surface, borderWidth: 2, hoverOffset: 6 }];
    } else if (kind === "scatter") {
      datasets = series.map((s, i) => ({ label: s.name, data: s.values.map((y, k) => ({ x: data.xs[k], y })).filter((p) => p.x !== null && p.y !== null), backgroundColor: colors[i], borderColor: surface, borderWidth: 2, pointRadius: 5, pointHoverRadius: 7 }));
    } else {
      datasets = series.map((s, i) => ({
        label: s.name, data: s.values, backgroundColor: kind === "area" ? colors[i] + "33" : colors[i], borderColor: kind === "column" || kind === "bar" ? surface : colors[i],
        borderWidth: kind === "column" || kind === "bar" ? 0 : 2, borderRadius: kind === "column" || kind === "bar" ? 4 : 0, borderSkipped: "start",
        fill: kind === "area" ? (ch.stacked ? (i ? "-1" : "origin") : "origin") : false, tension: 0.25, pointRadius: data.labels.length > 40 ? 0 : 3, pointHoverRadius: 5, spanGaps: true,
        maxBarThickness: 48, categoryPercentage: 0.8, barPercentage: 0.9,
      }));
    }
    const axis = (title) => ({ grid: { color: line, drawTicks: false }, border: { display: false }, ticks: { color: muted, padding: 6, font: { size: 11 } }, title: title ? { display: true, text: title, color: muted, font: { size: 11 } } : { display: false } });
    // Axis labels without the decimals a whole number doesn't need (GH₵4,000 rather than GH₵4,000.00)
    const tick = (v) => (nf && Number.isInteger(v) && !/[dmyh%]/i.test(nf) ? display(v, changeDecimals(nf, -10)).text : fmt(v));
    const valueAxis = { ...axis(), beginAtZero: true, stacked: Boolean(ch.stacked), ticks: { color: muted, padding: 6, font: { size: 11 }, callback: (v) => tick(v) } };
    const catAxis = { ...axis(data.xTitle), grid: { display: false }, stacked: Boolean(ch.stacked) };
    const horizontal = kind === "bar";
    return {
      type: round ? kind : kind === "column" || kind === "bar" ? "bar" : kind === "area" ? "line" : kind,
      data: { labels: data.labels, datasets },
      options: {
        responsive: false, animation: false, maintainAspectRatio: false, indexAxis: horizontal ? "y" : "x",
        layout: { padding: 8 },
        interaction: { mode: round || kind === "scatter" ? "nearest" : "index", intersect: round || kind === "scatter" },
        plugins: {
          legend: { display: ch.legend !== false && (round || datasets.length > 1), position: "bottom", labels: { color: ink, boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { size: 11 } } },
          title: { display: false },
          tooltip: { backgroundColor: css("--fu-tooltip", dark ? "#f0efec" : "#202020"), titleColor: dark ? "#111" : "#fff", bodyColor: dark ? "#111" : "#fff", padding: 8, cornerRadius: 8, callbacks: { label: (c) => `${c.dataset.label || c.label}: ${fmt(c.parsed && typeof c.parsed === "object" ? (kind === "scatter" ? c.parsed.y : horizontal ? c.parsed.x : c.parsed.y) : c.parsed)}` } },
        },
        scales: round ? {} : kind === "scatter" ? { x: { ...axis(data.xTitle), type: "linear" }, y: valueAxis } : horizontal ? { x: valueAxis, y: catAxis } : { x: catAxis, y: valueAxis },
      },
    };
  }

  // ---------- drawing ----------
  async function render() {
    const id = ctx.activeId();
    const list = id ? wb.items(id, "charts") : [];
    for (const [cid, x] of els) if (!list.some((c) => c.id === cid)) { x.chart && x.chart.destroy(); x.el.remove(); els.delete(cid); }
    if (!list.length) return;
    await loadChart();
    if (ctx.activeId() !== id) return;
    const sheetName = wb.sheet(id).get("name");
    for (const ch of list) {
      let x = els.get(ch.id);
      if (!x) x = build(ch);
      x.item = ch;
      x.title.textContent = ch.title || "";
      x.title.hidden = !ch.title;
      const data = chartData(ch, valueAt, sheetName);
      const empty = !data || !data.series.length || data.series.every((s) => s.values.every((v) => v === null));
      x.empty.hidden = !empty;
      x.empty.textContent = !data ? "This chart's range isn't valid. Edit the chart to fix it." : "No numbers to plot in " + ch.range;
      const theme = isDark();
      const sig = JSON.stringify([kindOf(ch), ch.stacked, ch.legend, ch.seriesIn, ch.headers, theme, data && data.series.length]);
      const size = [Math.round(ch.w * grid.zoom), Math.round(ch.h * grid.zoom) - (ch.title ? 28 : 0)];
      sizeCanvas(x, size);
      if (empty) { if (x.chart) { x.chart.destroy(); x.chart = null; } continue; }
      const cfg = config(ch, data);
      if (x.chart && x.sig === sig) {
        x.chart.data.labels = cfg.data.labels;
        cfg.data.datasets.forEach((d, i) => { if (x.chart.data.datasets[i]) Object.assign(x.chart.data.datasets[i], d); else x.chart.data.datasets.push(d); });
        x.chart.data.datasets.length = cfg.data.datasets.length;
        x.chart.options = cfg.options;
        x.chart.update("none");
      } else {
        if (x.chart) x.chart.destroy();
        x.chart = new ChartLib(x.canvas, cfg);
        x.sig = sig;
      }
      x.canvas.setAttribute("aria-label", `${ch.title || "Chart"}: ${kindOf(ch)} chart of ${ch.range}`);
    }
    place();
  }
  // Sizes in CSS pixels: Chart.js scales the canvas for the screen's pixel ratio itself
  function sizeCanvas(x, [w, hgt]) {
    hgt = Math.max(60, hgt);
    if (x.size && x.size[0] === w && x.size[1] === hgt) return;
    x.size = [w, hgt];
    x.canvas.style.width = `${w}px`;
    x.canvas.style.height = `${hgt}px`;
    if (x.chart) x.chart.resize(w, hgt);
    else { x.canvas.width = w; x.canvas.height = hgt; }
  }
  function build(ch) {
    const canvas = h("canvas", { role: "img" });
    const title = h("div", { class: "sx-chart-title" });
    const empty = h("div", { class: "sx-chart-empty", hidden: true });
    const more = h("button", { type: "button", class: "sx-chart-more", "aria-label": "Chart options" }, [icon("more", 16)]);
    const resize = h("div", { class: "sx-chart-resize", "aria-hidden": "true" });
    const el = h("div", { class: "sx-chart", tabindex: "0", "data-id": ch.id }, [title, canvas, empty, readOnly ? null : more, readOnly ? null : resize]);
    const x = { el, canvas, title, empty, chart: null, sig: null, item: ch };
    els.set(ch.id, x);
    grid.overlay.append(el);
    more.addEventListener("pointerdown", (e) => e.stopPropagation());
    more.addEventListener("click", (e) => { e.stopPropagation(); select(ch.id); chartMenu(more, x.item); });
    el.addEventListener("dblclick", () => { if (!readOnly) edit(x.item.id); });
    el.addEventListener("keydown", (e) => {
      if ((e.key === "Delete" || e.key === "Backspace") && !readOnly) { e.preventDefault(); remove(x.item.id); }
      if (e.key === "Enter" && !readOnly) edit(x.item.id);
      if (e.key === "Escape") { deselect(); ctx.closeSide("chart"); }
    });
    // Drag to move, corner to resize
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      select(x.item.id);
      if (readOnly) return;
      const resizing = e.target === resize;
      const start = { x: e.clientX, y: e.clientY, left: el.offsetLeft, top: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
      let moved = false;
      el.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
        if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return;
        moved = true;
        el.classList.add("dragging");
        if (resizing) {
          const w = Math.max(200, start.w + dx), hh = Math.max(150, start.h + dy);
          el.style.width = `${w}px`;
          el.style.height = `${hh}px`;
          sizeCanvas(x, [w, hh - (x.item.title ? 28 : 0)]);
        } else {
          el.style.left = `${start.left + dx}px`;
          el.style.top = `${start.top + dy}px`;
        }
      };
      const up = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        el.removeEventListener("pointercancel", up);
        el.classList.remove("dragging");
        if (!moved) return;
        const item = x.item;
        if (resizing) save({ ...item, w: Math.round(el.offsetWidth / grid.zoom), h: Math.round(el.offsetHeight / grid.zoom) });
        else save({ ...item, anchor: grid.anchorAt(el.offsetLeft, el.offsetTop) });
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
    });
    return x;
  }
  // Keep each chart over its anchor cell as the grid scrolls and zooms
  function place() {
    const clip = grid.bodyClip();
    grid.overlay.style.clipPath = `inset(${clip.y}px 0 0 ${clip.x}px)`;
    for (const x of els.values()) {
      const ch = x.item;
      if (!ch.anchor || x.el.classList.contains("dragging")) continue;
      const p = grid.anchorPoint(ch.anchor);
      x.el.style.left = `${p.x}px`;
      x.el.style.top = `${p.y}px`;
      // A chart in the scrolling part of the sheet goes under the frozen rows and columns (and the headers)
      const edgeTop = grid.hh + (ch.anchor.r >= grid.fr ? grid.frozenH : 0), edgeLeft = grid.hw + (ch.anchor.c >= grid.fc ? grid.frozenW : 0);
      const cutTop = Math.max(0, edgeTop - p.y), cutLeft = Math.max(0, edgeLeft - p.x);
      x.el.style.clipPath = cutTop || cutLeft ? `inset(${cutTop}px 0 0 ${cutLeft}px)` : "";
      x.el.style.width = `${Math.round(ch.w * grid.zoom)}px`;
      x.el.style.height = `${Math.round(ch.h * grid.zoom)}px`;
      sizeCanvas(x, [Math.round(ch.w * grid.zoom), Math.round(ch.h * grid.zoom) - (ch.title ? 28 : 0)]);
    }
  }

  // ---------- editing ----------
  function save(item) {
    const id = ctx.activeId();
    wb.putItem(id, "charts", item, LOCAL);
  }
  function select(id) {
    selected = id;
    for (const [cid, x] of els) x.el.classList.toggle("on", cid === id);
  }
  function deselect() {
    selected = null;
    for (const x of els.values()) x.el.classList.remove("on");
  }
  function remove(id) {
    wb.deleteItem(ctx.activeId(), "charts", id, LOCAL);
    if (ctx.sideKind() === "chart") ctx.closeSide("chart");
    deselect();
  }
  function chartMenu(anchor, item) {
    ctx.menu(anchor, [
      { label: "Edit chart", disabled: readOnly, run: () => edit(item.id) },
      { label: "Download as PNG", run: () => downloadPng(item.id) },
      { label: "Copy data range", run: () => navigator.clipboard && navigator.clipboard.writeText(item.range).catch(() => {}) },
      "-",
      { label: "Delete chart", danger: true, disabled: readOnly, run: () => remove(item.id) },
    ]);
  }
  function downloadPng(id) {
    const x = els.get(id);
    if (!x || !x.chart) { toast("This chart has nothing to download yet."); return; }
    // Paint on the page colour so the PNG isn't transparent
    const src = x.canvas;
    const out = document.createElement("canvas");
    out.width = src.width;
    out.height = src.height + (x.item.title ? 48 : 0);
    const g = out.getContext("2d");
    g.fillStyle = css("--fu-surface", "#ffffff");
    g.fillRect(0, 0, out.width, out.height);
    if (x.item.title) { g.fillStyle = css("--fu-ink", "#202020"); g.font = `600 ${22}px Geist, Arial, sans-serif`; g.fillText(x.item.title, 16, 32); }
    g.drawImage(src, 0, x.item.title ? 48 : 0);
    const a = document.createElement("a");
    a.href = out.toDataURL("image/png");
    a.download = `${(x.item.title || "chart").replace(/[^\w -]+/g, "").trim() || "chart"}.png`;
    a.click();
  }
  function create() {
    if (readOnly) return;
    const id = ctx.activeId();
    let rg = ctx.selection();
    if (rg.r1 === rg.r2 && rg.c1 === rg.c2) rg = ctx.currentRegion(rg.r1, rg.c1);
    if (!rg) { toast("Select the data to chart first (with its headings)."); return; }
    // A sensible first guess: dates or many points → line; one series of few categories → column
    const rows = rg.r2 - rg.r1;
    const firstData = calc.value(id, Math.min(rg.r1 + 1, rg.r2), rg.c1);
    const st = wb.style(id, Math.min(rg.r1 + 1, rg.r2), rg.c1);
    const dateLike = typeof firstData === "number" && st && st.nf && /[dmy]/i.test(st.nf);
    const kind = dateLike || rows > 24 ? "line" : "column";
    const item = {
      ...fromKind(kind), range: formatRange(rg), title: "", headers: typeof calc.value(id, rg.r1, rg.c2) === "string" || calc.value(id, rg.r1, rg.c2) === null,
      seriesIn: "cols", legend: true, stacked: false, w: 480, h: 300, anchor: { r: rg.r1, c: Math.min(rg.c2 + 2, 700), dx: 0, dy: 0 },
    };
    const cid = wb.putItem(id, "charts", item, LOCAL);
    grid.reveal(rg.r1, Math.min(rg.c2 + 4, 700));
    setTimeout(() => { select(cid); edit(cid); }, 50);
  }
  function edit(id) {
    const sheetId = ctx.activeId();
    const get = () => wb.items(sheetId, "charts").find((c) => c.id === id);
    let item = get();
    if (!item) return;
    select(id);
    const update = (patch) => { item = { ...get(), ...patch }; save(item); };
    const types = h("div", { class: "sx-chart-types", role: "radiogroup", "aria-label": "Chart type" });
    const drawTypes = () => types.replaceChildren(...CHART_TYPES.map((t) => {
      const on = kindOf(item) === t.id;
      const b = h("button", { type: "button", role: "radio", class: "sx-chart-type" + (on ? " on" : ""), "aria-checked": String(on), text: t.label });
      b.addEventListener("click", () => { update(fromKind(t.id)); drawTypes(); });
      return b;
    }));
    drawTypes();
    const rangeIn = h("input", { class: "sx-input", value: item.range, "aria-label": "Data range", spellcheck: "false" });
    const rangeOk = () => String(rangeIn.value).split(",").every((p) => parseRange(p.trim()));
    rangeIn.addEventListener("change", () => { if (rangeOk()) update({ range: rangeIn.value.trim() }); else toast("Give the data as a range like A1:C10 (join areas with commas)."); });
    const useSel = h("button", { type: "button", class: "sx-btn", text: "Use selection", onclick: () => { const rg = ctx.selection(); rangeIn.value = formatRange(rg); update({ range: rangeIn.value }); } });
    const titleIn = h("input", { class: "sx-input", value: item.title || "", maxlength: "120", placeholder: "Chart title", "aria-label": "Title" });
    let t = null;
    titleIn.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => update({ title: titleIn.value }), 300); });
    const box = (label, prop, on = (v) => v !== false) => {
      const b = h("input", { type: "checkbox" });
      b.checked = on(item[prop]);
      b.addEventListener("change", () => update({ [prop]: b.checked }));
      return h("label", { class: "sx-check" }, [b, label]);
    };
    const seriesIn = h("select", { class: "sx-input", "aria-label": "Series are in" }, [h("option", { value: "cols", text: "Columns" }), h("option", { value: "rows", text: "Rows" })]);
    seriesIn.value = item.seriesIn === "rows" ? "rows" : "cols";
    seriesIn.addEventListener("change", () => update({ seriesIn: seriesIn.value }));
    ctx.openSide("chart", "Chart", [
      h("div", { class: "sx-label", text: "Type" }), types,
      h("label", { class: "sx-field" }, [h("span", { text: "Title" }), titleIn]),
      h("label", { class: "sx-field" }, [h("span", { text: "Data" }), rangeIn]), useSel,
      h("label", { class: "sx-field" }, [h("span", { text: "Series are in" }), seriesIn]),
      box("First row/column holds names", "headers"),
      box("Show legend", "legend"),
      box("Stack the series", "stacked", (v) => Boolean(v)),
      h("p", { class: "sx-muted sx-small", text: "The chart updates when its data changes, for everyone. Drag it to move it; drag its corner to resize." }),
      h("div", { class: "sx-row" }, [
        h("button", { type: "button", class: "sx-btn", text: "Download PNG", onclick: () => downloadPng(id) }),
        h("button", { type: "button", class: "sx-btn sx-danger", text: "Delete chart", onclick: () => remove(id) }),
      ]),
    ]);
  }

  return {
    render,
    place,
    create,
    deselect,
    refresh(structureChanged) {
      clearTimeout(timer);
      timer = setTimeout(render, structureChanged ? 0 : 150);
    },
    destroy() { clearTimeout(timer); for (const x of els.values()) { x.chart && x.chart.destroy(); x.el.remove(); } els.clear(); },
  };
}
