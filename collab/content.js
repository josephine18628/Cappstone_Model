// Read and edit a document's content on the server, in the same Yjs shape the editor (Tiptap's
// y-tiptap binding) uses: each node is a Y.XmlElement named after its type with its attributes,
// runs of text are a Y.XmlText whose formatting attributes are the marks ({ bold: {}, link: { href } }).
// Used when an agent (MCP) reads or writes a document: edits go through the live room, so anyone
// with the document open sees them immediately and they're recorded in the history like any edit.
import * as Y from "yjs";
import { applySheetEdit } from "./sheets.js";

// Marks that may overlap (comments) are stored as "name--hash"; the name is what matters here
const markName = (key) => key.replace(/--.*$/, "");

// ---------- ProseMirror JSON → Yjs ----------

function marksToAttributes(marks) {
  const out = {};
  for (const m of marks || []) if (m && m.type) out[m.type] = m.attrs && typeof m.attrs === "object" ? m.attrs : {};
  return out;
}

function textType(nodes) {
  const t = new Y.XmlText();
  const delta = nodes.filter((n) => typeof n.text === "string" && n.text.length).map((n) => ({ insert: n.text, attributes: marksToAttributes(n.marks) }));
  if (delta.length) t.applyDelta(delta);
  return t;
}

export function toY(node) {
  const el = new Y.XmlElement(node.type);
  for (const [key, value] of Object.entries(node.attrs || {})) if (value !== null && value !== undefined) el.setAttribute(key, value);
  const children = [];
  let run = [];
  for (const child of node.content || []) {
    if (child.type === "text") {
      run.push(child);
      continue;
    }
    if (run.length) children.push(textType(run));
    run = [];
    children.push(toY(child));
  }
  if (run.length) children.push(textType(run));
  if (children.length) el.insert(0, children);
  return el;
}

// ---------- Yjs → ProseMirror JSON ----------

function fromText(t) {
  const out = [];
  for (const d of t.toDelta()) {
    if (typeof d.insert !== "string" || !d.insert) continue;
    const node = { type: "text", text: d.insert };
    const marks = Object.entries(d.attributes || {})
      .filter(([key]) => markName(key) !== "ychange")
      .map(([key, attrs]) => (attrs && typeof attrs === "object" && Object.keys(attrs).length ? { type: markName(key), attrs } : { type: markName(key) }));
    if (marks.length) node.marks = marks;
    out.push(node);
  }
  return out;
}

export function fromY(type) {
  if (type instanceof Y.XmlText) return fromText(type);
  if (!(type instanceof Y.XmlElement)) return [];
  const node = { type: type.nodeName };
  const attrs = type.getAttributes();
  if (Object.keys(attrs).length) node.attrs = attrs;
  const content = type.toArray().flatMap(fromY);
  if (content.length) node.content = content;
  return [node];
}

export const readContent = (doc) => doc.getXmlFragment("default").toArray().flatMap(fromY);

// ---------- sections ----------

const plain = (type) => (type instanceof Y.XmlText ? type.toDelta().map((d) => (typeof d.insert === "string" ? d.insert : "")).join("") : type instanceof Y.XmlElement ? type.toArray().map(plain).join("") : "");
const norm = (s) => String(s || "").toLowerCase().replace(/^\s*(chapter\s+)?[\divx]+(\.\d+)*[.)]?\s+/i, "").replace(/\s+/g, " ").trim();

export function headings(doc) {
  return doc.getXmlFragment("default").toArray()
    .map((t, index) => (t instanceof Y.XmlElement && t.nodeName === "heading" ? { index, level: Number(t.getAttribute("level")) || 1, text: plain(t) } : null))
    .filter(Boolean);
}

// The heading whose text matches best (exact, then starts with, then contains), optionally at a level
export function findHeading(doc, text, level) {
  const want = norm(text);
  const list = headings(doc).filter((h) => !level || h.level === Number(level));
  return list.find((h) => norm(h.text) === want) || list.find((h) => norm(h.text).startsWith(want)) || list.find((h) => norm(h.text).includes(want)) || null;
}

// A section runs from its heading to the next heading at the same or a higher level
function sectionEnd(doc, heading) {
  const next = headings(doc).find((h) => h.index > heading.index && h.level <= heading.level);
  return next ? next.index : doc.getXmlFragment("default").length;
}

// ---------- edits ----------

// Apply one edit. Returns { ok } or { error, headings } (so the caller can say what's there).
export function applyEdit(doc, edit) {
  const sheetResult = applySheetEdit(doc, edit);
  if (sheetResult) return sheetResult;
  const fileResult = applyFileEdit(doc, edit);
  if (fileResult) return fileResult;
  const fragment = doc.getXmlFragment("default");
  const nodes = (edit.nodes || []).map(toY);
  const where = () => ({ error: `No heading matches “${edit.heading}”.`, headings: headings(doc).map((h) => ({ level: h.level, text: h.text })) });
  switch (edit.op) {
    case "append":
      if (nodes.length) fragment.insert(fragment.length, nodes);
      return { ok: true };
    case "prepend":
      if (nodes.length) fragment.insert(0, nodes);
      return { ok: true };
    case "replace":
      if (fragment.length) fragment.delete(0, fragment.length);
      if (nodes.length) fragment.insert(0, nodes);
      return { ok: true };
    case "after_heading": case "section_append": case "section_replace": {
      const h = findHeading(doc, edit.heading, edit.level);
      if (!h) return where();
      if (edit.op === "after_heading") {
        if (nodes.length) fragment.insert(h.index + 1, nodes);
      } else {
        const end = sectionEnd(doc, h);
        if (edit.op === "section_replace" && end > h.index + 1) fragment.delete(h.index + 1, end - h.index - 1);
        const at = edit.op === "section_replace" ? h.index + 1 : end;
        if (nodes.length) fragment.insert(at, nodes);
      }
      return { ok: true, heading: h.text };
    }
    case "replace_text": {
      const find = String(edit.find || "");
      if (!find) return { error: "Say what text to find." };
      let count = 0;
      const visit = (type) => {
        if (type instanceof Y.XmlElement) return type.toArray().forEach(visit);
        if (!(type instanceof Y.XmlText)) return;
        // Replace from the end so earlier positions stay valid; keep the formatting of the text replaced
        const delta = type.toDelta();
        const text = delta.map((d) => (typeof d.insert === "string" ? d.insert : "￼")).join("");
        const positions = [];
        for (let i = text.indexOf(find); i > -1; i = text.indexOf(find, i + find.length)) positions.push(i);
        for (const pos of (edit.all ? positions : positions.slice(0, Math.max(0, 1 - count))).reverse()) {
          let offset = 0;
          let attributes = {};
          for (const d of delta) {
            const len = typeof d.insert === "string" ? d.insert.length : 1;
            if (pos < offset + len) { attributes = d.attributes || {}; break; }
            offset += len;
          }
          type.delete(pos, find.length);
          if (edit.replace) type.insert(pos, String(edit.replace), attributes);
          count++;
        }
      };
      fragment.toArray().forEach(visit);
      return count ? { ok: true, replaced: count } : { error: `“${find}” isn't in the document.` };
    }
  }
  return { error: "Unknown edit." };
}

// ---------- LaTeX projects (files in ydoc.getMap("files")) ----------

export function readFiles(doc) {
  const out = {};
  doc.getMap("files").forEach((v, path) => {
    out[path] = v instanceof Y.Text ? { text: v.toString() } : v && v.url ? { url: v.url } : { image: true, bytes: Math.round(((v && v.data) || "").length * 0.75) };
  });
  return out;
}

function setFile(doc, path, value) {
  const files = doc.getMap("files");
  if (typeof value !== "string") { files.set(path, value); return; }
  const current = files.get(path);
  if (current instanceof Y.Text) {
    // Replace only what changed (common prefix/suffix), so collaborators' cursors stay put
    const old = current.toString();
    let start = 0;
    while (start < old.length && start < value.length && old[start] === value[start]) start++;
    let end = 0;
    while (end < old.length - start && end < value.length - start && old[old.length - 1 - end] === value[value.length - 1 - end]) end++;
    if (old.length - start - end) current.delete(start, old.length - start - end);
    if (value.length - start - end) current.insert(start, value.slice(start, value.length - end));
    return;
  }
  const y = new Y.Text();
  y.insert(0, value);
  files.set(path, y);
}

export function applyFileEdit(doc, edit) {
  const safe = (p) => typeof p === "string" && /^[\w.-]+(\/[\w.-]+)*$/.test(p) && !p.split("/").includes("..");
  if (edit.op === "latex_init") {
    const meta = doc.getMap("meta");
    if (meta.get("initialized")) return { ok: true, already: true };
    for (const [path, value] of Object.entries(edit.files || {})) if (safe(path)) setFile(doc, path, value);
    meta.set("main", edit.main || "main.tex");
    if (edit.template) meta.set("template", edit.template);
    meta.set("initialized", true);
    return { ok: true };
  }
  if (edit.op !== "set_file" && edit.op !== "delete_file") return null; // not a file edit
  if (!safe(edit.path)) return { error: "Use a file name like chapters/introduction.tex." };
  if (edit.op === "set_file") {
    const value = edit.url ? { url: String(edit.url) } : String(edit.text ?? "");
    if (edit.append && typeof value === "string") {
      const current = doc.getMap("files").get(edit.path);
      setFile(doc, edit.path, (current instanceof Y.Text ? current.toString() : "") + value);
    } else setFile(doc, edit.path, value);
    return { ok: true };
  }
  if (edit.op === "delete_file") {
    if (doc.getMap("meta").get("main") === edit.path) return { error: "That's the main file; it can't be deleted." };
    if (!doc.getMap("files").has(edit.path)) return { error: `There's no file called ${edit.path}.` };
    doc.getMap("files").delete(edit.path);
    return { ok: true };
  }
}

export function wordCount(doc) {
  const text = doc.getXmlFragment("default").toArray().map(plain).join(" ");
  return (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
}
