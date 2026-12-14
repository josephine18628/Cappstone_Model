// Project notes, live for everyone on the project (Yjs over the note's room):
//  - text:     a typed note (Tiptap: headings, lists, checklists, highlights)
//  - board:    a whiteboard (pen, highlighter, shapes, arrows, text, eraser; pan and zoom; PNG export)
//  - stickies: a sticky-note board (colours, drag, votes, tidy up)
// Everyone's pointer shows on the boards; undo only undoes your own changes.
import * as Y from "yjs";
import YProvider from "y-partyserver/provider";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extensions";
import Highlight from "@tiptap/extension-highlight";
import { TaskList, TaskItem } from "@tiptap/extension-list";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";

const COLORS = ["#4928fd", "#e5484d", "#18b170", "#d99a06", "#2a6fb8", "#ba81ee", "#f4889a", "#0f7d4f"];
const colorFor = (id) => COLORS[[...String(id)].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length];
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const SVG = "http://www.w3.org/2000/svg";
const svg = (tag, attrs = {}) => {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) n.setAttribute(k, v);
  return n;
};
const h = (tag, attrs = {}, kids = []) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of [].concat(kids)) if (c) n.append(c);
  return n;
};

// The room, awareness ("who's here") and status reporting shared by all three kinds
function connect(noteId, user, { onStatus, onPeers }) {
  const ydoc = new Y.Doc();
  const provider = new YProvider(location.host, noteId, ydoc, { prefix: `/api/notes/${encodeURIComponent(noteId)}/live` });
  const color = colorFor(user.id);
  provider.awareness.setLocalStateField("user", { name: user.name, color, id: user.id, avatar: user.avatar });
  provider.on("status", (e) => onStatus && onStatus(e.status));
  const peers = () => {
    const list = [];
    provider.awareness.getStates().forEach((s, id) => { if (id !== provider.awareness.clientID && s.user) list.push({ clientId: id, ...s.user, pointer: s.pointer, draft: s.draft }); });
    if (onPeers) onPeers(list);
    return list;
  };
  provider.awareness.on("change", peers);
  return { ydoc, provider, color, peers, destroy() { provider.awareness.off("change", peers); provider.destroy(); ydoc.destroy(); } };
}

// ---------------------------------------------------------------- typed note
function mountText(element, room, user) {
  const host = h("div", { class: "note-prose" });
  element.append(host);
  const editor = new Editor({
    element: host,
    extensions: [
      StarterKit.configure({ undoRedo: false, link: { openOnClick: false } }),
      Placeholder.configure({ placeholder: "Start typing your notes… (# for a heading, [ ] for a checklist)" }),
      Highlight,
      TaskList,
      TaskItem.configure({ nested: true }),
      Collaboration.configure({ document: room.ydoc }),
      CollaborationCaret.configure({ provider: room.provider, user: { name: user.name, color: room.color } }),
    ],
    editorProps: { attributes: { class: "note-editor", "aria-label": "Note text" } },
  });
  return {
    editor,
    command(name) {
      const c = editor.chain().focus();
      const run = {
        h1: () => c.toggleHeading({ level: 1 }), h2: () => c.toggleHeading({ level: 2 }), bold: () => c.toggleBold(), italic: () => c.toggleItalic(),
        strike: () => c.toggleStrike(), highlight: () => c.toggleHighlight(), bullets: () => c.toggleBulletList(), numbers: () => c.toggleOrderedList(),
        checklist: () => c.toggleTaskList(), quote: () => c.toggleBlockquote(), code: () => c.toggleCodeBlock(), rule: () => c.setHorizontalRule(),
        undo: () => c.undo(), redo: () => c.redo(),
      }[name];
      if (run) run().run();
    },
    isActive: (name, attrs) => editor.isActive(name, attrs),
    text: () => editor.getText(),
    destroy() { editor.destroy(); },
  };
}

// ---------------------------------------------------------------- shared canvas helpers
// Remote pointers, drawn over a board in board coordinates
function pointerLayer(container, toScreen) {
  const layer = h("div", { class: "nb-pointers", "aria-hidden": "true" });
  container.append(layer);
  return (peers) => {
    layer.replaceChildren(...peers.filter((p) => p.pointer).map((p) => {
      const at = toScreen(p.pointer.x, p.pointer.y);
      const node = h("div", { class: "nb-pointer", style: `transform:translate(${at.x}px,${at.y}px);--c:${p.color}` }, [h("span", { text: p.name })]);
      node.insertAdjacentHTML("afterbegin", '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M1 1l5.5 13 2-5.5 5.5-2z" fill="var(--c)" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/></svg>');
      return node;
    }));
  };
}

function throttle(fn, ms) {
  let last = 0, timer = null, pending = null;
  return (...args) => {
    pending = args;
    const now = Date.now();
    if (now - last >= ms) { last = now; fn(...pending); pending = null; }
    else if (!timer) timer = setTimeout(() => { timer = null; last = Date.now(); if (pending) fn(...pending); pending = null; }, ms - (now - last));
  };
}

// ---------------------------------------------------------------- whiteboard
export const BOARD_COLORS = ["#1f2328", "#e5484d", "#2a78d6", "#18b170", "#d99a06", "#ba81ee"];
export const BOARD_SIZES = { thin: 2, medium: 4, thick: 8 };

function smooth(points) {
  if (points.length < 4) return "";
  let d = `M${points[0]} ${points[1]}`;
  if (points.length === 4) return d + ` L${points[2]} ${points[3]}`;
  for (let i = 2; i < points.length - 2; i += 2) {
    const mx = (points[i] + points[i + 2]) / 2, my = (points[i + 1] + points[i + 3]) / 2;
    d += ` Q${points[i]} ${points[i + 1]} ${mx} ${my}`;
  }
  return d + ` L${points[points.length - 2]} ${points[points.length - 1]}`;
}

function drawItem(item, { draft = false } = {}) {
  const g = svg("g", { "data-id": draft ? null : item.id, class: "nb-item" });
  const stroke = item.color || "#1f2328";
  const width = item.size || 4;
  const hit = (el) => { el.setAttribute("class", "nb-hit"); el.setAttribute("stroke-width", String(Math.max(14, width + 10))); return el; };
  if (item.type === "stroke") {
    const d = item.points.length === 2 ? `M${item.points[0]} ${item.points[1]} l0.01 0` : smooth(item.points);
    const attrs = { d, fill: "none", stroke, "stroke-width": width, "stroke-linecap": "round", "stroke-linejoin": "round" };
    if (item.tool === "highlighter") Object.assign(attrs, { "stroke-opacity": "0.35", "stroke-width": width * 4 });
    g.append(svg("path", attrs));
    if (!draft) g.append(hit(svg("path", { d, fill: "none", stroke: "transparent" })));
  } else if (item.type === "rect" || item.type === "ellipse") {
    const x = Math.min(item.x, item.x + item.w), y = Math.min(item.y, item.y + item.h), w = Math.abs(item.w), hh = Math.abs(item.h);
    const shape = item.type === "rect"
      ? svg("rect", { x, y, width: w, height: hh, rx: 6, fill: item.fill ? stroke + "22" : "none", stroke, "stroke-width": width })
      : svg("ellipse", { cx: x + w / 2, cy: y + hh / 2, rx: w / 2, ry: hh / 2, fill: item.fill ? stroke + "22" : "none", stroke, "stroke-width": width });
    g.append(shape);
    if (!draft) { const c = shape.cloneNode(); c.setAttribute("stroke", "transparent"); c.setAttribute("fill", item.fill ? "transparent" : "none"); g.append(hit(c)); }
  } else if (item.type === "arrow" || item.type === "line") {
    const { x1, y1, x2, y2 } = item;
    g.append(svg("line", { x1, y1, x2, y2, stroke, "stroke-width": width, "stroke-linecap": "round" }));
    if (item.type === "arrow") {
      const a = Math.atan2(y2 - y1, x2 - x1), len = 10 + width * 2.2;
      const p = (ang) => `${x2 - len * Math.cos(a + ang)},${y2 - len * Math.sin(a + ang)}`;
      g.append(svg("polyline", { points: `${p(0.45)} ${x2},${y2} ${p(-0.45)}`, fill: "none", stroke, "stroke-width": width, "stroke-linecap": "round", "stroke-linejoin": "round" }));
    }
    if (!draft) g.append(hit(svg("line", { x1, y1, x2, y2, stroke: "transparent" })));
  } else if (item.type === "text") {
    const size = 14 + (item.size || 4) * 2.5;
    const t = svg("text", { x: item.x, y: item.y, fill: stroke, "font-size": size, "font-family": "inherit", "dominant-baseline": "hanging" });
    String(item.text || "").split("\n").forEach((line, i) => { const s = svg("tspan", { x: item.x, dy: i ? size * 1.25 : 0 }); s.textContent = line || " "; t.append(s); });
    g.append(t);
  }
  return g;
}

function moved(item, dx, dy) {
  const it = { ...item };
  if (it.type === "stroke") it.points = it.points.map((v, i) => Math.round((v + (i % 2 ? dy : dx)) * 10) / 10);
  else if (it.type === "arrow" || it.type === "line") Object.assign(it, { x1: it.x1 + dx, y1: it.y1 + dy, x2: it.x2 + dx, y2: it.y2 + dy });
  else Object.assign(it, { x: it.x + dx, y: it.y + dy });
  return it;
}

function mountBoard(element, room) {
  const items = room.ydoc.getMap("items"); // id -> plain object; z-order by `z`
  const undo = new Y.UndoManager(items, { captureTimeout: 400 });
  const opts = { tool: "pen", color: BOARD_COLORS[0], size: "medium", fill: false };
  const view = { x: 0, y: 0, k: 1 };
  let selected = null;
  let listeners = [];
  const emit = () => listeners.forEach((f) => f());

  const wrap = h("div", { class: "nb-board", tabindex: "0", "aria-label": "Whiteboard. Draw with the pointer; Delete removes the selected item." });
  const surface = svg("svg", { class: "nb-svg", role: "img", "aria-label": "Whiteboard drawing" });
  const grid = svg("defs");
  grid.innerHTML = '<pattern id="nb-dots" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" class="nb-dot"/></pattern>';
  const bg = svg("rect", { class: "nb-bg", x: -50000, y: -50000, width: 100000, height: 100000, fill: "url(#nb-dots)" });
  const world = svg("g");
  const content = svg("g");
  const drafts = svg("g", { class: "nb-drafts" });
  const selection = svg("rect", { class: "nb-selection", fill: "none", rx: 6, visibility: "hidden" });
  world.append(bg, content, drafts, selection);
  surface.append(grid, world);
  wrap.append(surface);
  element.append(wrap);
  const textInput = h("textarea", { class: "nb-text-input", rows: "1", "aria-label": "Text on the whiteboard", hidden: true });
  wrap.append(textInput);

  const applyView = () => {
    world.setAttribute("transform", `translate(${view.x} ${view.y}) scale(${view.k})`);
    grid.firstChild.setAttribute("patternTransform", "");
    drawPointers(room.peers());
    emit();
  };
  const toBoard = (e) => { const r = surface.getBoundingClientRect(); return { x: (e.clientX - r.left - view.x) / view.k, y: (e.clientY - r.top - view.y) / view.k }; };
  const toScreen = (x, y) => ({ x: x * view.k + view.x, y: y * view.k + view.y });
  const drawPointers = pointerLayer(wrap, toScreen);

  const sorted = () => [...items.values()].sort((a, b) => (a.z || 0) - (b.z || 0));
  function render() {
    content.replaceChildren(...sorted().map((it) => drawItem(it)));
    showSelection();
  }
  function showSelection() {
    const node = selected && content.querySelector(`[data-id="${selected}"]`);
    if (!node) { selection.setAttribute("visibility", "hidden"); if (selected && !items.has(selected)) selected = null; return; }
    const b = node.getBBox();
    Object.entries({ x: b.x - 6, y: b.y - 6, width: b.width + 12, height: b.height + 12, visibility: "visible" }).forEach(([k, v]) => selection.setAttribute(k, v));
  }
  items.observe(render);
  // Other people's strokes appear while they draw
  const drawDrafts = (peers) => drafts.replaceChildren(...peers.filter((p) => p.draft).map((p) => drawItem(p.draft, { draft: true })));
  room.provider.awareness.on("change", () => { const p = room.peers(); drawPointers(p); drawDrafts(p); });

  const nextZ = () => sorted().reduce((m, it) => Math.max(m, it.z || 0), 0) + 1;
  const put = (it) => room.ydoc.transact(() => items.set(it.id, it));
  const sendPointer = throttle((p) => room.provider.awareness.setLocalStateField("pointer", p), 50);
  const sendDraft = throttle((d) => room.provider.awareness.setLocalStateField("draft", d), 60);

  let action = null;
  let spaceDown = false;
  surface.addEventListener("pointerdown", (e) => {
    if (e.button === 2) return;
    wrap.focus({ preventScroll: true });
    const p = toBoard(e);
    const tool = spaceDown || e.button === 1 ? "hand" : opts.tool;
    surface.setPointerCapture(e.pointerId);
    const target = e.target.closest && e.target.closest("[data-id]");
    if (tool === "hand") { action = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }; wrap.classList.add("panning"); return; }
    if (tool === "select") {
      selected = target ? target.getAttribute("data-id") : null;
      showSelection();
      emit();
      if (selected) action = { kind: "move", start: p, item: items.get(selected), node: target };
      else action = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
      return;
    }
    if (tool === "eraser") { action = { kind: "erase" }; if (target) items.delete(target.getAttribute("data-id")); return; }
    if (tool === "text") { e.preventDefault(); startText(p); return; }
    const base = { id: uid(), color: opts.color, size: BOARD_SIZES[opts.size], author: room.provider.awareness.getLocalState().user.id };
    const r = (v) => Math.round(v * 10) / 10;
    if (tool === "pen" || tool === "highlighter") action = { kind: "draw", item: { ...base, type: "stroke", tool, points: [r(p.x), r(p.y)] } };
    else if (tool === "rect" || tool === "ellipse") action = { kind: "draw", start: p, item: { ...base, type: tool, x: p.x, y: p.y, w: 0, h: 0, fill: opts.fill } };
    else if (tool === "arrow" || tool === "line") action = { kind: "draw", start: p, item: { ...base, type: tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y } };
    if (action) redrawLocal();
  });
  let localDraft = null;
  function redrawLocal() {
    if (localDraft) localDraft.remove();
    localDraft = action && action.kind === "draw" ? drawItem(action.item, { draft: true }) : null;
    if (localDraft) drafts.append(localDraft);
  }
  surface.addEventListener("pointermove", (e) => {
    const p = toBoard(e);
    sendPointer({ x: Math.round(p.x), y: Math.round(p.y) });
    if (!action) return;
    if (action.kind === "pan") { view.x = action.vx + e.clientX - action.sx; view.y = action.vy + e.clientY - action.sy; applyView(); return; }
    if (action.kind === "erase") {
      const hit = document.elementFromPoint(e.clientX, e.clientY);
      const g = hit && hit.closest && hit.closest("[data-id]");
      if (g && content.contains(g)) items.delete(g.getAttribute("data-id"));
      return;
    }
    if (action.kind === "move") {
      action.dx = p.x - action.start.x; action.dy = p.y - action.start.y;
      action.node.setAttribute("transform", `translate(${action.dx} ${action.dy})`);
      selection.setAttribute("transform", `translate(${action.dx} ${action.dy})`);
      return;
    }
    const it = action.item;
    if (it.type === "stroke") {
      const n = it.points.length;
      const dx = p.x - it.points[n - 2], dy = p.y - it.points[n - 1];
      if (dx * dx + dy * dy < 4 / (view.k * view.k)) return;
      it.points.push(Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10);
    } else if (it.type === "rect" || it.type === "ellipse") {
      it.w = p.x - action.start.x; it.h = p.y - action.start.y;
      if (e.shiftKey) { const s = Math.max(Math.abs(it.w), Math.abs(it.h)); it.w = Math.sign(it.w || 1) * s; it.h = Math.sign(it.h || 1) * s; }
    } else { it.x2 = p.x; it.y2 = p.y; }
    redrawLocal();
    sendDraft(it);
  });
  const finish = () => {
    if (!action) return;
    const a = action;
    action = null;
    wrap.classList.remove("panning");
    if (a.kind === "move") {
      a.node.removeAttribute("transform");
      selection.removeAttribute("transform");
      if (a.dx || a.dy) put(moved(a.item, a.dx, a.dy));
      return;
    }
    if (a.kind !== "draw") return;
    room.provider.awareness.setLocalStateField("draft", null);
    redrawLocal();
    const it = a.item;
    const tiny = (it.type === "rect" || it.type === "ellipse") ? Math.abs(it.w) < 3 && Math.abs(it.h) < 3 : (it.type === "arrow" || it.type === "line") ? Math.hypot(it.x2 - it.x1, it.y2 - it.y1) < 4 : false;
    if (tiny) return;
    if (it.type === "rect" || it.type === "ellipse") { if (it.w < 0) { it.x += it.w; it.w = -it.w; } if (it.h < 0) { it.y += it.h; it.h = -it.h; } }
    put({ ...it, z: nextZ() });
  };
  surface.addEventListener("pointerup", finish);
  surface.addEventListener("pointercancel", finish);
  surface.addEventListener("pointerleave", () => room.provider.awareness.setLocalStateField("pointer", null));
  surface.addEventListener("dblclick", (e) => {
    const target = e.target.closest && e.target.closest("[data-id]");
    const it = target && items.get(target.getAttribute("data-id"));
    if (it && it.type === "text") startText({ x: it.x, y: it.y }, it);
    else if (!target && (opts.tool === "select" || opts.tool === "hand")) startText(toBoard(e));
  });

  // Zoom with the wheel (pinch on a trackpad), pan with two-finger scroll
  surface.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const r = surface.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
    } else { view.x -= e.deltaX; view.y -= e.deltaY; applyView(); }
  }, { passive: false });
  function zoomAt(factor, sx, sy) {
    const k = Math.min(4, Math.max(0.2, view.k * factor));
    view.x = sx - ((sx - view.x) * k) / view.k;
    view.y = sy - ((sy - view.y) * k) / view.k;
    view.k = k;
    applyView();
  }

  // Text: a textarea placed on the board; Enter adds a line, Escape or a click elsewhere saves
  function startText(p, existing) {
    const at = toScreen(p.x, p.y);
    const size = (14 + BOARD_SIZES[opts.size] * 2.5) * view.k;
    Object.assign(textInput.style, { left: at.x + "px", top: at.y + "px", fontSize: size + "px", color: existing ? existing.color : opts.color });
    textInput.hidden = false;
    textInput.value = existing ? existing.text : "";
    textInput.dataset.editing = existing ? existing.id : "";
    textInput._at = p;
    if (existing) { const node = content.querySelector(`[data-id="${existing.id}"]`); if (node) node.style.opacity = "0"; }
    fit();
    setTimeout(() => textInput.focus(), 0);
  }
  function fit() { textInput.style.height = "auto"; textInput.style.height = textInput.scrollHeight + "px"; textInput.style.width = Math.max(120, Math.min(560, textInput.value.split("\n").reduce((m, l) => Math.max(m, l.length), 0) * 0.62 * parseFloat(textInput.style.fontSize) + 24)) + "px"; }
  textInput.addEventListener("input", fit);
  function commitText() {
    if (textInput.hidden) return;
    const text = textInput.value.replace(/\s+$/, "");
    const editing = textInput.dataset.editing;
    textInput.hidden = true;
    const old = editing && items.get(editing);
    if (!text) { if (old) items.delete(editing); return; }
    if (old) put({ ...old, text });
    else put({ id: uid(), type: "text", x: textInput._at.x, y: textInput._at.y, text, color: opts.color, size: BOARD_SIZES[opts.size], z: nextZ() });
    render();
  }
  textInput.addEventListener("blur", commitText);
  textInput.addEventListener("keydown", (e) => { if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) { e.preventDefault(); textInput.blur(); } e.stopPropagation(); });

  wrap.addEventListener("keydown", (e) => {
    if (e.target !== wrap) return;
    if ((e.key === "Delete" || e.key === "Backspace") && selected) { items.delete(selected); selected = null; emit(); e.preventDefault(); }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? undo.redo() : undo.undo(); }
    else if (e.key === " ") { spaceDown = true; wrap.classList.add("hand"); e.preventDefault(); }
    else if (!e.metaKey && !e.ctrlKey) {
      const key = { v: "select", h: "hand", p: "pen", m: "highlighter", r: "rect", o: "ellipse", a: "arrow", l: "line", t: "text", e: "eraser" }[e.key.toLowerCase()];
      if (key) { api.setTool(key); }
    }
  });
  wrap.addEventListener("keyup", (e) => { if (e.key === " ") { spaceDown = false; wrap.classList.remove("hand"); } });

  render();
  // Start with everything in view (after the first sync, when there is something)
  room.provider.once("synced", () => setTimeout(() => api.fit(), 0));
  const ro = new ResizeObserver(() => drawPointers(room.peers()));
  ro.observe(wrap);

  const api = {
    options: opts,
    get scale() { return view.k; },
    get selected() { return selected; },
    setTool(tool) { opts.tool = tool; selected = null; showSelection(); wrap.dataset.tool = tool; emit(); },
    set(key, value) {
      opts[key] = value;
      // Changing colour or size with something selected changes it
      const it = selected && items.get(selected);
      if (it && (key === "color" || key === "size" || key === "fill")) put({ ...it, [key]: key === "size" ? BOARD_SIZES[value] : value });
      emit();
    },
    zoom(f) { const r = surface.getBoundingClientRect(); zoomAt(f, r.width / 2, r.height / 2); },
    fit() {
      const b = content.getBBox();
      const r = surface.getBoundingClientRect();
      if (!items.size || !b.width || !r.width) { view.x = r.width / 2 - 300; view.y = 40; view.k = 1; applyView(); return; }
      const k = Math.min(1.5, Math.max(0.2, Math.min((r.width - 80) / b.width, (r.height - 80) / b.height)));
      view.k = k; view.x = (r.width - b.width * k) / 2 - b.x * k; view.y = (r.height - b.height * k) / 2 - b.y * k;
      applyView();
    },
    undo: () => undo.undo(), redo: () => undo.redo(),
    canUndo: () => undo.undoStack.length > 0, canRedo: () => undo.redoStack.length > 0,
    deleteSelected() { if (selected) { items.delete(selected); selected = null; emit(); } },
    clear() { room.ydoc.transact(() => [...items.keys()].forEach((k) => items.delete(k))); },
    count: () => items.size,
    onChange(f) { listeners.push(f); },
    // A PNG of everything on the board, on a white background
    async png() {
      const b = content.getBBox();
      const pad = 32, w = Math.ceil(b.width + pad * 2) || 400, hh = Math.ceil(b.height + pad * 2) || 300;
      const out = svg("svg", { xmlns: SVG, width: w * 2, height: hh * 2, viewBox: `${b.x - pad} ${b.y - pad} ${w} ${hh}` });
      out.append(svg("rect", { x: b.x - pad, y: b.y - pad, width: w, height: hh, fill: "#ffffff" }), content.cloneNode(true));
      out.querySelectorAll(".nb-hit").forEach((n) => n.remove());
      out.setAttribute("font-family", getComputedStyle(wrap).fontFamily);
      const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(out)], { type: "image/svg+xml" }));
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      const canvas = Object.assign(document.createElement("canvas"), { width: w * 2, height: hh * 2 });
      canvas.getContext("2d").drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      return new Promise((res) => canvas.toBlob(res, "image/png"));
    },
    destroy() { ro.disconnect(); items.unobserve(render); undo.destroy(); },
  };
  wrap.dataset.tool = opts.tool;
  return api;
}

// ---------------------------------------------------------------- sticky notes
export const STICKY_COLORS = { yellow: "#ffe58a", pink: "#ffc4d6", green: "#bff0c8", blue: "#bfdcff", purple: "#dccfff", orange: "#ffd1a8" };
const STICKY_W = 200, STICKY_H = 168;

function bindTextarea(ta, ytext, origin) {
  let rel = null;
  const remember = () => { rel = Y.createRelativePositionFromTypeIndex(ytext, ta.selectionStart); };
  ta.value = ytext.toString();
  ta.addEventListener("input", () => {
    const now = ta.value, before = ytext.toString();
    let start = 0;
    while (start < now.length && start < before.length && now[start] === before[start]) start++;
    let endA = before.length, endB = now.length;
    while (endA > start && endB > start && before[endA - 1] === now[endB - 1]) { endA--; endB--; }
    ytext.doc.transact(() => {
      if (endA > start) ytext.delete(start, endA - start);
      if (endB > start) ytext.insert(start, now.slice(start, endB));
    }, origin);
    remember();
  });
  ["select", "keyup", "click", "focus"].forEach((ev) => ta.addEventListener(ev, remember));
  const observer = (event) => {
    if (event.transaction.origin === origin) return;
    const focused = document.activeElement === ta;
    ta.value = ytext.toString();
    if (focused && rel) {
      const abs = Y.createAbsolutePositionFromRelativePosition(rel, ytext.doc);
      if (abs) ta.setSelectionRange(abs.index, abs.index);
    }
  };
  ytext.observe(observer);
  return () => ytext.unobserve(observer);
}

function mountStickies(element, room, user) {
  const notes = room.ydoc.getMap("stickies"); // id -> Y.Map { x, y, color, text: Y.Text, author, authorId, votes: Y.Map, z }
  const undo = new Y.UndoManager(notes, { captureTimeout: 600 });
  const origin = { local: true };
  undo.addTrackedOrigin(origin);
  let listeners = [];
  const emit = () => listeners.forEach((f) => f());
  let color = "yellow";
  let filter = "";

  const wrap = h("div", { class: "nb-stickies", "aria-label": "Sticky-note board. Double-click empty space to add a note." });
  const plane = h("div", { class: "ns-plane" });
  wrap.append(plane);
  element.append(wrap);
  const toBoard = (e) => { const r = plane.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const drawPointers = pointerLayer(plane, (x, y) => ({ x, y }));
  const sendPointer = throttle((p) => room.provider.awareness.setLocalStateField("pointer", p), 50);
  plane.addEventListener("pointermove", (e) => { const p = toBoard(e); sendPointer({ x: Math.round(p.x), y: Math.round(p.y) }); });
  plane.addEventListener("pointerleave", () => room.provider.awareness.setLocalStateField("pointer", null));
  room.provider.awareness.on("change", () => drawPointers(room.peers()));

  const nodes = new Map(); // id -> { el, unbind }
  const maxZ = () => [...notes.values()].reduce((m, n) => Math.max(m, n.get("z") || 0), 0);

  function add(x, y, text = "") {
    const id = uid();
    room.ydoc.transact(() => {
      const n = new Y.Map();
      const t = new Y.Text();
      if (text) t.insert(0, text);
      n.set("x", Math.max(8, Math.round(x))); n.set("y", Math.max(8, Math.round(y))); n.set("color", color); n.set("text", t);
      n.set("author", user.name); n.set("authorId", user.id); n.set("votes", new Y.Map()); n.set("z", maxZ() + 1); n.set("created", Date.now());
      notes.set(id, n);
    }, origin);
    requestAnimationFrame(() => { const node = nodes.get(id); if (node) node.el.querySelector("textarea").focus(); });
    return id;
  }

  function build(id, n) {
    const ta = h("textarea", { class: "ns-text", "aria-label": "Sticky note", placeholder: "Write something…", maxlength: "1000" });
    const votes = h("button", { type: "button", class: "ns-vote", title: "Vote for this note" });
    const swatches = h("div", { class: "ns-colors", role: "group", "aria-label": "Note colour" }, Object.entries(STICKY_COLORS).map(([name, hex]) =>
      h("button", { type: "button", class: "ns-swatch", style: `background:${hex}`, "aria-label": name, "data-color": name, onclick: () => room.ydoc.transact(() => n.set("color", name), origin) })));
    const del = h("button", { type: "button", class: "ns-del", "aria-label": "Delete note", title: "Delete note", onclick: () => room.ydoc.transact(() => notes.delete(id), origin) });
    del.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
    const grip = h("div", { class: "ns-grip", title: "Drag to move" }, [h("span", { class: "ns-author" }), swatches, del]);
    const card = h("div", { class: "ns-note", "data-id": id }, [grip, ta, h("div", { class: "ns-foot" }, [votes])]);
    votes.addEventListener("click", () => {
      const v = n.get("votes");
      room.ydoc.transact(() => (v.get(user.id) ? v.delete(user.id) : v.set(user.id, true)), origin);
    });
    // Drag by the top bar
    grip.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      const sx = e.clientX, sy = e.clientY, ox = n.get("x"), oy = n.get("y");
      card.classList.add("dragging");
      room.ydoc.transact(() => n.set("z", maxZ() + 1), origin);
      const move = (ev) => { card.style.left = Math.max(0, ox + ev.clientX - sx) + "px"; card.style.top = Math.max(0, oy + ev.clientY - sy) + "px"; };
      const up = (ev) => {
        grip.removeEventListener("pointermove", move); grip.removeEventListener("pointerup", up);
        card.classList.remove("dragging");
        room.ydoc.transact(() => { n.set("x", Math.max(0, Math.round(ox + ev.clientX - sx))); n.set("y", Math.max(0, Math.round(oy + ev.clientY - sy))); }, origin);
      };
      grip.addEventListener("pointermove", move);
      grip.addEventListener("pointerup", up);
    });
    ta.addEventListener("keydown", (e) => { if (e.key === "Escape") ta.blur(); });
    const unbind = bindTextarea(ta, n.get("text"), origin);
    const node = { el: card, unbind, n };
    nodes.set(id, node);
    plane.append(card);
    paint(node);
    return node;
  }

  function paint({ el: card, n }) {
    card.style.left = n.get("x") + "px";
    card.style.top = n.get("y") + "px";
    card.style.zIndex = String(n.get("z") || 1);
    card.style.setProperty("--ns", STICKY_COLORS[n.get("color")] || STICKY_COLORS.yellow);
    card.querySelector(".ns-author").textContent = n.get("author") || "";
    card.querySelectorAll(".ns-swatch").forEach((s) => s.classList.toggle("on", s.dataset.color === n.get("color")));
    const v = n.get("votes");
    const count = v ? v.size : 0;
    const mine = v && v.get(user.id);
    const btn = card.querySelector(".ns-vote");
    btn.textContent = "👍 " + (count || "");
    btn.classList.toggle("on", Boolean(mine));
    btn.setAttribute("aria-pressed", String(Boolean(mine)));
    const text = n.get("text").toString().toLowerCase();
    card.classList.toggle("dim", Boolean(filter) && !text.includes(filter) && !(n.get("author") || "").toLowerCase().includes(filter));
  }

  function sync() {
    for (const [id, node] of nodes) if (!notes.has(id)) { node.unbind(); node.el.remove(); nodes.delete(id); }
    let maxX = 0, maxY = 0;
    for (const [id, n] of notes) {
      const node = nodes.get(id) || build(id, n);
      if (node.n !== n) { node.unbind(); node.el.remove(); nodes.delete(id); build(id, n); continue; }
      paint(node);
      maxX = Math.max(maxX, n.get("x") + STICKY_W); maxY = Math.max(maxY, n.get("y") + STICKY_H);
    }
    // The board grows with its notes (and always leaves room to add more)
    plane.style.width = Math.max(wrap.clientWidth, maxX + 400) + "px";
    plane.style.height = Math.max(wrap.clientHeight, maxY + 300) + "px";
    emit();
  }
  notes.observeDeep(sync);
  sync();

  plane.addEventListener("dblclick", (e) => {
    if (e.target !== plane) return;
    const p = toBoard(e);
    add(p.x - STICKY_W / 2, p.y - 20);
  });

  return {
    add() {
      // Next free spot, left to right
      const taken = [...notes.values()].map((n) => [n.get("x"), n.get("y")]);
      const cols = Math.max(1, Math.floor((wrap.clientWidth - 24) / (STICKY_W + 16)));
      for (let i = 0; i < 400; i++) {
        const x = 16 + (i % cols) * (STICKY_W + 16) + wrap.scrollLeft, y = 16 + Math.floor(i / cols) * (STICKY_H + 16) + wrap.scrollTop;
        if (!taken.some(([tx, ty]) => Math.abs(tx - x) < STICKY_W * 0.6 && Math.abs(ty - y) < STICKY_H * 0.6)) return add(x, y);
      }
      return add(24, 24);
    },
    setColor(c) { color = c; emit(); },
    get color() { return color; },
    filter(q) { filter = String(q || "").toLowerCase().trim(); for (const node of nodes.values()) paint(node); },
    // Arrange notes in a grid, grouped by colour, most-voted first
    tidy() {
      const cols = Math.max(1, Math.floor((wrap.clientWidth - 24) / (STICKY_W + 16)));
      const order = Object.keys(STICKY_COLORS);
      const list = [...notes.values()].sort((a, b) => order.indexOf(a.get("color")) - order.indexOf(b.get("color")) || (b.get("votes")?.size || 0) - (a.get("votes")?.size || 0) || (a.get("created") || 0) - (b.get("created") || 0));
      room.ydoc.transact(() => list.forEach((n, i) => { n.set("x", 16 + (i % cols) * (STICKY_W + 16)); n.set("y", 16 + Math.floor(i / cols) * (STICKY_H + 16)); }), origin);
    },
    count: () => notes.size,
    undo: () => undo.undo(), redo: () => undo.redo(),
    // Plain text of every note, for copying into a document
    text: () => [...notes.values()].sort((a, b) => (b.get("votes")?.size || 0) - (a.get("votes")?.size || 0)).map((n) => `- ${n.get("text").toString().trim()}${n.get("votes")?.size ? ` (${n.get("votes").size} 👍)` : ""}`).filter((l) => l !== "- ").join("\n"),
    onChange(f) { listeners.push(f); },
    destroy() { notes.unobserveDeep(sync); for (const node of nodes.values()) node.unbind(); undo.destroy(); },
  };
}

// ---------------------------------------------------------------- entry point
export function mountNote({ element, noteId, kind, user, onStatus, onPeers }) {
  const room = connect(noteId, user, { onStatus, onPeers });
  const inner = kind === "board" ? mountBoard(element, room) : kind === "stickies" ? mountStickies(element, room, user) : mountText(element, room, user);
  return Object.assign(inner, {
    kind,
    peers: room.peers,
    destroy() { inner.destroy(); room.destroy(); element.replaceChildren(); },
  });
}

export { colorFor };
