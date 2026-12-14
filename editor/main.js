// Kowari document editor: Tiptap (ProseMirror) + Yjs for real-time collaboration.
// Built into src/app/editor.bundle.js with `npm run build` in this folder.
//
// What it adds on top of a plain rich-text editor:
//  - automatic numbering of chapters/sections (1, 1.1, 1.1.1) and of figure/table captions
//  - self-updating Table of Contents / List of Figures / List of Tables blocks whose entries link to the section
//  - page breaks, a "/" command menu, and an HTML renderer used for PDF export (with page numbers via Paged.js)
import { Editor, Extension, Mark, Node, mergeAttributes } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extensions";
import TextAlign from "@tiptap/extension-text-align";
import Highlight from "@tiptap/extension-highlight";
import Image from "@tiptap/extension-image";
import { Table, TableRow, TableHeader, TableCell } from "@tiptap/extension-table";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import { TextStyle, Color, FontFamily, FontSize, LineHeight } from "@tiptap/extension-text-style";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import * as L from "lucide";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import * as Y from "yjs";
import YProvider from "y-partyserver/provider";
import { ASHESI_TEMPLATE, PROPOSAL_TEMPLATE } from "./templates.js";

export { Y };

// Word import/export are large and rarely used, so they load on demand
export const exportDocx = async (state) => (await import("./docx-export.js")).exportDocx(state);

// Icons (Lucide, the set the Extend editors use), returned as SVG elements
const ICON_SET = {
  undo: L.Undo2, redo: L.Redo2, bold: L.Bold, italic: L.Italic, underline: L.Underline, strike: L.Strikethrough,
  sup: L.Superscript, sub: L.Subscript, color: L.Baseline, highlight: L.Highlighter, link: L.Link,
  left: L.AlignLeft, center: L.AlignCenter, right: L.AlignRight, justify: L.AlignJustify,
  bullets: L.List, numbers: L.ListOrdered, quote: L.TextQuote, table: L.Table, image: L.Image, toc: L.ListTree,
  pagebreak: L.SeparatorHorizontal, moon: L.Moon, sun: L.Sun, comment: L.MessageSquare, addComment: L.MessageSquarePlus,
  readonly: L.PencilOff, upload: L.Upload, download: L.Download, pages: L.PanelLeft, plus: L.Plus, minus: L.Minus,
  history: L.History, pdf: L.FileDown, back: L.ArrowLeft, check: L.Check, close: L.X, numbering: L.Hash,
  caption: L.Captions, chevron: L.ChevronDown, trash: L.Trash2, reply: L.CornerDownRight, users: L.Users,
};
export function icon(name, size = 16) {
  const svg = L.createElement(ICON_SET[name] || L.X);
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("lucide");
  return svg;
}

const uid = () => Math.random().toString(36).slice(2, 10);

// ---------- Attributes: numbered headings, caption paragraphs, stable ids for linking ----------
const DocumentAttributes = Extension.create({
  name: "kowariAttributes",
  addGlobalAttributes() {
    const idAttr = {
      default: null,
      parseHTML: (el) => el.getAttribute("data-uid"),
      renderHTML: (a) => (a.uid ? { "data-uid": a.uid, id: `s-${a.uid}` } : {}),
    };
    return [
      {
        types: ["heading"],
        attributes: {
          uid: idAttr,
          numbered: {
            default: true,
            parseHTML: (el) => el.getAttribute("data-unnumbered") !== "true",
            renderHTML: (a) => (a.numbered === false ? { "data-unnumbered": "true" } : {}),
          },
        },
      },
      {
        types: ["paragraph"],
        attributes: {
          uid: idAttr,
          // "figure" / "table": a caption, numbered and collected into the lists; "cover": title-page text
          kind: {
            default: null,
            parseHTML: (el) => el.getAttribute("data-kind"),
            renderHTML: (a) => (a.kind ? { "data-kind": a.kind } : {}),
          },
        },
      },
    ];
  },
});

const needsId = (node) => node.type.name === "heading" || (node.type.name === "paragraph" && (node.attrs.kind === "figure" || node.attrs.kind === "table"));

// Give every heading and caption a unique id (splitting a heading copies its id, so duplicates are fixed too)
const UniqueIds = Extension.create({
  name: "kowariUniqueIds",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("kowariUniqueIds"),
        appendTransaction(transactions, _old, state) {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          const seen = new Set();
          let tr = null;
          state.doc.descendants((node, pos) => {
            if (!needsId(node)) return;
            if (!node.attrs.uid || seen.has(node.attrs.uid)) {
              tr = tr || state.tr;
              const id = uid();
              tr.setNodeMarkup(pos, undefined, { ...node.attrs, uid: id });
              seen.add(id);
            } else seen.add(node.attrs.uid);
          });
          if (tr) tr.setMeta("addToHistory", false);
          return tr;
        },
      }),
    ];
  },
});

// ---------- Numbering and outline ----------
// mode: "none" (Notion style), "numeric" (1, 1.1) or "chapters" (Chapter 1:, 1.1, ...)
export function computeOutline(doc, mode) {
  const counters = [0, 0, 0, 0];
  let figures = 0;
  let tables = 0;
  let mainStarted = false;
  const headings = [];
  const captions = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "heading") {
      const level = node.attrs.level;
      let label = "";
      if (mode !== "none" && node.attrs.numbered !== false) {
        counters[level - 1]++;
        for (let i = level; i < counters.length; i++) counters[i] = 0;
        if (level === 1) {
          figures = 0;
          tables = 0;
          mainStarted = true;
        }
        const parts = counters.slice(0, level);
        // Sections before the first chapter (unusual) still get a sensible number
        if (parts.every((p) => p > 0)) label = level === 1 ? (mode === "chapters" ? `Chapter ${parts[0]}:` : `${parts[0]}`) : parts.join(".");
        else label = parts.filter((p) => p > 0).join(".");
      }
      headings.push({ uid: node.attrs.uid, level, text: node.textContent, label, numbered: node.attrs.numbered !== false, pos, front: !mainStarted });
      return false;
    }
    if (node.type.name === "paragraph" && (node.attrs.kind === "figure" || node.attrs.kind === "table")) {
      const isFigure = node.attrs.kind === "figure";
      const n = isFigure ? ++figures : ++tables;
      const chapter = mode !== "none" && mainStarted ? `${counters[0]}.` : "";
      captions.push({ uid: node.attrs.uid, kind: node.attrs.kind, number: `${chapter}${n}`, label: `${isFigure ? "Figure" : "Table"} ${chapter}${n}:`, text: node.textContent, pos, front: !mainStarted });
      return false;
    }
    return true;
  });
  return { headings, captions, mode };
}

const outlineKey = new PluginKey("kowariOutline");

function NumberingExtension(getMode, onOutline) {
  return Extension.create({
    name: "kowariNumbering",
    addProseMirrorPlugins() {
      const build = (doc) => {
        const outline = computeOutline(doc, getMode());
        const decorations = [];
        for (const h of outline.headings) {
          const node = doc.nodeAt(h.pos);
          if (node && h.label) decorations.push(Decoration.node(h.pos, h.pos + node.nodeSize, { "data-number": h.label }));
        }
        for (const c of outline.captions) {
          const node = doc.nodeAt(c.pos);
          if (node) decorations.push(Decoration.node(c.pos, c.pos + node.nodeSize, { "data-number": c.label }));
        }
        return { outline, decorations: DecorationSet.create(doc, decorations) };
      };
      return [
        new Plugin({
          key: outlineKey,
          state: {
            init: (_c, state) => build(state.doc),
            apply: (tr, value, _old, state) => (tr.docChanged || tr.getMeta(outlineKey) ? build(state.doc) : value),
          },
          props: { decorations: (state) => outlineKey.getState(state).decorations },
          view: () => ({
            update: (view, prev) => {
              const now = outlineKey.getState(view.state);
              if (prev && outlineKey.getState(prev) === now) return;
              onOutline(now.outline);
            },
          }),
        }),
      ];
    },
  });
}

// ---------- Comments: a mark on the text; the threads live in the shared "comments" map ----------
const CommentMark = Mark.create({
  name: "comment",
  inclusive: false,
  excludes: "",
  addAttributes: () => ({
    id: { default: null, parseHTML: (el) => el.getAttribute("data-comment"), renderHTML: (a) => (a.id ? { "data-comment": a.id } : {}) },
  }),
  parseHTML: () => [{ tag: "span[data-comment]" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { class: "comment-mark" }), 0],
});

const TEXT_STYLE = [TextStyle, Color, FontFamily, FontSize, LineHeight, Subscript, Superscript, CommentMark];

// ---------- Blocks: page break, table of contents, list of figures/tables ----------
const PageBreak = Node.create({
  name: "pageBreak",
  group: "block",
  atom: true,
  selectable: true,
  parseHTML: () => [{ tag: "div[data-page-break]" }],
  renderHTML: () => ["div", { "data-page-break": "", class: "page-break" }, ["span", {}, "Page break"]],
});

const liveLists = new Set();
let currentOutline = { headings: [], captions: [], mode: "none" };

function renderList(dom, kind, onJump) {
  const title = { contents: "Table of Contents", figures: "List of Figures", tables: "List of Tables" }[kind];
  const entries =
    kind === "contents"
      ? currentOutline.headings.filter((h) => h.text.trim())
      : currentOutline.captions.filter((c) => c.kind === (kind === "figures" ? "figure" : "table"));
  dom.replaceChildren();
  const head = document.createElement("div");
  head.className = "toc-head";
  head.textContent = title;
  const hint = document.createElement("span");
  hint.className = "toc-hint";
  hint.textContent = "Updates automatically";
  head.append(hint);
  dom.append(head);
  if (!entries.length) {
    const empty = document.createElement("p");
    empty.className = "toc-empty";
    empty.textContent = kind === "contents" ? "Add headings and they'll appear here." : `Add a ${kind === "figures" ? "figure" : "table"} caption ("/caption") and it'll appear here.`;
    dom.append(empty);
    return;
  }
  const list = document.createElement("ol");
  list.className = "toc-list";
  for (const e of entries) {
    const li = document.createElement("li");
    li.className = kind === "contents" ? `toc-l${e.level}${e.level === 1 || !e.numbered ? " toc-strong" : ""}` : "toc-l2";
    const a = document.createElement("a");
    a.href = `#s-${e.uid}`;
    const num = kind === "contents" ? e.label : e.number;
    if (num) {
      const n = document.createElement("span");
      n.className = "toc-num";
      n.textContent = num;
      a.append(n);
    }
    a.append(document.createTextNode(e.text || "Untitled"));
    a.addEventListener("click", (event) => {
      event.preventDefault();
      onJump(e.uid);
    });
    li.append(a);
    list.append(li);
  }
  dom.append(list);
}

function ListBlock(onJump) {
  return Node.create({
    name: "tocBlock",
    group: "block",
    atom: true,
    selectable: true,
    addAttributes: () => ({ kind: { default: "contents", parseHTML: (el) => el.getAttribute("data-toc") || "contents", renderHTML: (a) => ({ "data-toc": a.kind }) } }),
    parseHTML: () => [{ tag: "div[data-toc]" }],
    renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { class: "toc-block" })],
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement("div");
        dom.className = "toc-block";
        dom.contentEditable = "false";
        const view = { kind: node.attrs.kind, render: () => renderList(dom, view.kind, onJump) };
        liveLists.add(view);
        view.render();
        return {
          dom,
          update: (updated) => {
            if (updated.type.name !== "tocBlock") return false;
            view.kind = updated.attrs.kind;
            view.render();
            return true;
          },
          destroy: () => liveLists.delete(view),
          ignoreMutation: () => true,
        };
      };
    },
  });
}

// ---------- "/" command menu ----------
export const COMMANDS = [
  { id: "p", label: "Text", hint: "Plain paragraph", keys: "text paragraph", run: (c) => c.setParagraph() },
  { id: "h1", label: "Chapter heading", hint: "Heading 1, starts a chapter", keys: "h1 heading chapter title", run: (c) => c.setHeading({ level: 1 }) },
  { id: "h2", label: "Section heading", hint: "Heading 2, like 1.1", keys: "h2 heading section", run: (c) => c.setHeading({ level: 2 }) },
  { id: "h3", label: "Subsection heading", hint: "Heading 3, like 1.1.1", keys: "h3 heading subsection", run: (c) => c.setHeading({ level: 3 }) },
  { id: "h4", label: "Sub-subsection heading", hint: "Heading 4, like 1.1.1.1", keys: "h4 heading", run: (c) => c.setHeading({ level: 4 }) },
  { id: "hf", label: "Front-matter heading", hint: "Unnumbered: Abstract, Declaration…", keys: "front matter unnumbered heading abstract declaration references appendix", run: (c) => c.setHeading({ level: 1 }).updateAttributes("heading", { numbered: false }) },
  { id: "toc", label: "Table of contents", hint: "Builds itself from your headings", keys: "toc table of contents", run: (c) => c.insertContent({ type: "tocBlock", attrs: { kind: "contents" } }) },
  { id: "lof", label: "List of figures", hint: "Builds itself from figure captions", keys: "list of figures lof", run: (c) => c.insertContent({ type: "tocBlock", attrs: { kind: "figures" } }) },
  { id: "lot", label: "List of tables", hint: "Builds itself from table captions", keys: "list of tables lot", run: (c) => c.insertContent({ type: "tocBlock", attrs: { kind: "tables" } }) },
  { id: "figcap", label: "Figure caption", hint: "Numbered like Figure 1.1", keys: "caption figure", run: (c) => c.setParagraph().updateAttributes("paragraph", { kind: "figure", textAlign: "center" }) },
  { id: "tabcap", label: "Table caption", hint: "Numbered like Table 1.1", keys: "caption table", run: (c) => c.setParagraph().updateAttributes("paragraph", { kind: "table", textAlign: "center" }) },
  { id: "ul", label: "Bulleted list", hint: "", keys: "bullet list ul", run: (c) => c.toggleBulletList() },
  { id: "ol", label: "Numbered list", hint: "", keys: "numbered ordered list ol", run: (c) => c.toggleOrderedList() },
  { id: "quote", label: "Quote", hint: "", keys: "quote blockquote", run: (c) => c.toggleBlockquote() },
  { id: "table", label: "Table", hint: "3 × 3 with a header row", keys: "table grid", run: (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }) },
  { id: "image", label: "Image from link", hint: "Paste an image address", keys: "image picture figure photo", run: null },
  { id: "code", label: "Code", hint: "Code block", keys: "code", run: (c) => c.toggleCodeBlock() },
  { id: "hr", label: "Divider", hint: "", keys: "divider rule hr line", run: (c) => c.setHorizontalRule() },
  { id: "pb", label: "Page break", hint: "Next content starts on a new page", keys: "page break new page", run: (c) => c.insertContent({ type: "pageBreak" }) },
];

function SlashMenu(onImage) {
  return Extension.create({
    name: "kowariSlash",
    addProseMirrorPlugins() {
      const editor = this.editor;
      const key = new PluginKey("kowariSlash");
      let menu = null;
      let items = [];
      let active = 0;
      let range = null;

      const close = () => {
        if (menu) menu.remove();
        menu = null;
        range = null;
      };
      const choose = (item) => {
        if (!range) return;
        const chain = editor.chain().focus().deleteRange(range);
        if (item.id === "image") {
          chain.run();
          close();
          onImage();
          return;
        }
        item.run(chain).run();
        close();
      };
      const render = (view) => {
        if (!menu) {
          menu = document.createElement("div");
          menu.className = "slash-menu";
          menu.setAttribute("role", "listbox");
          document.body.append(menu);
        }
        menu.replaceChildren();
        if (!items.length) {
          const none = document.createElement("div");
          none.className = "slash-empty";
          none.textContent = "No matching blocks";
          menu.append(none);
        }
        items.forEach((item, i) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "slash-item" + (i === active ? " active" : "");
          b.setAttribute("role", "option");
          b.setAttribute("aria-selected", String(i === active));
          const t = document.createElement("b");
          t.textContent = item.label;
          b.append(t);
          if (item.hint) {
            const h = document.createElement("span");
            h.textContent = item.hint;
            b.append(h);
          }
          b.addEventListener("mousedown", (e) => {
            e.preventDefault();
            choose(item);
          });
          menu.append(b);
        });
        const coords = view.coordsAtPos(range.from);
        const top = Math.min(coords.bottom + 6, window.innerHeight - Math.min(menu.offsetHeight, 340) - 8);
        menu.style.left = `${Math.min(coords.left, window.innerWidth - 300)}px`;
        menu.style.top = `${top}px`;
        menu.querySelector(".active")?.scrollIntoView({ block: "nearest" });
      };

      return [
        new Plugin({
          key,
          view: () => ({
            update: (view) => {
              const { state } = view;
              const { selection } = state;
              if (!selection.empty || !editor.isEditable) return close();
              const $from = selection.$from;
              if (!$from.parent.isTextblock || $from.parent.type.name === "codeBlock") return close();
              const before = $from.parent.textBetween(0, $from.parentOffset, null, "￼");
              const match = before.match(/(?:^|\s)\/([\w ]{0,24})$/);
              if (!match) return close();
              const query = match[1].trim().toLowerCase();
              const filtered = COMMANDS.filter((c) => !query || c.label.toLowerCase().includes(query) || c.keys.includes(query));
              if (!range || filtered.length !== items.length) active = 0;
              items = filtered;
              range = { from: selection.from - match[1].length - 1, to: selection.from };
              render(view);
            },
            destroy: close,
          }),
          props: {
            handleKeyDown: (_view, event) => {
              if (!menu || !range) return false;
              if (event.key === "ArrowDown") { active = (active + 1) % Math.max(items.length, 1); render(editor.view); return true; }
              if (event.key === "ArrowUp") { active = (active - 1 + items.length) % Math.max(items.length, 1); render(editor.view); return true; }
              if (event.key === "Enter" && items[active]) { choose(items[active]); return true; }
              if (event.key === "Escape") { close(); return true; }
              return false;
            },
          },
        }),
      ];
    },
  });
}

// ---------- Mounting the live editor ----------
const COLORS = ["#4928fd", "#e5484d", "#18b170", "#d99a06", "#2a6fb8", "#ba81ee", "#f4889a", "#0f7d4f"];
export const colorFor = (id) => COLORS[[...String(id)].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length];

export function mountEditor({ element, docId, user, template, seed, ownerName, onStatus, onOutline, onPeers, onMeta, onImage, readOnly }) {
  const ydoc = new Y.Doc();
  const meta = ydoc.getMap("meta");
  const provider = new YProvider(location.host, docId, ydoc, { prefix: `/api/documents/${encodeURIComponent(docId)}/live` });

  let editor;
  // Scroll only the document area, so the title bar and toolbar stay in place
  const jump = (id) => {
    const target = element.querySelector(`[data-uid="${id}"]`);
    if (!target) return;
    const scroller = target.closest(".doc-scroll");
    if (!scroller) return target.scrollIntoView({ behavior: "smooth", block: "start" });
    const offset = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    scroller.scrollTo({ top: scroller.scrollTop + offset - 24, behavior: "smooth" });
  };
  const emitOutline = (outline) => {
    currentOutline = outline;
    liveLists.forEach((v) => v.render());
    onOutline && onOutline(outline);
  };

  editor = new Editor({
    element,
    editable: !readOnly,
    extensions: [
      StarterKit.configure({ undoRedo: false, heading: { levels: [1, 2, 3, 4] }, link: { openOnClick: false, autolink: true } }),
      Placeholder.configure({
        placeholder: ({ node }) => (node.type.name === "heading" ? "Heading" : "Type ‘/’ for headings, contents, captions and more"),
        showOnlyCurrent: true,
      }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Highlight.configure({ multicolor: true }),
      ...TEXT_STYLE,
      Image.configure({ inline: false, allowBase64: true }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      DocumentAttributes,
      UniqueIds,
      PageBreak,
      ListBlock(jump),
      NumberingExtension(() => meta.get("numbering") || "none", emitOutline),
      SlashMenu(() => onImage && onImage()),
      Collaboration.configure({ document: ydoc, field: "default" }),
      CollaborationCaret.configure({ provider, user: { name: user.name, color: colorFor(user.id) } }),
    ],
  });

  // Recompute numbering when the numbering mode changes (it lives outside the document content)
  meta.observe(() => {
    editor.view.dispatch(editor.state.tr.setMeta(outlineKey, true));
    onMeta && onMeta(meta.toJSON());
  });

  provider.on("status", ({ status }) => onStatus && onStatus(status));
  provider.on("sync", (synced) => {
    if (!synced) return;
    onStatus && onStatus("synced");
    // First open of a new document: fill in its template exactly once
    if (!meta.get("initialized")) {
      ydoc.transact(() => {
        if (meta.get("initialized")) return;
        meta.set("initialized", true);
        // The owner's name goes on the cover, whoever happens to open the document first
        const author = ownerName || user.name;
        if (template === "ashesi") {
          meta.set("numbering", "chapters");
          meta.set("style", "ashesi");
          meta.set("cover", true);
          editor.commands.setContent(ASHESI_TEMPLATE(author, seed));
        } else if (template === "proposal") {
          meta.set("numbering", "chapters");
          meta.set("cover", true);
          editor.commands.setContent(PROPOSAL_TEMPLATE(author, seed));
        }
      });
    }
    onMeta && onMeta(meta.toJSON());
  });

  // Who else is here
  const awareness = provider.awareness;
  const peers = () => {
    const list = [];
    awareness.getStates().forEach((state, clientId) => {
      if (clientId !== awareness.clientID && state.user) list.push({ clientId, ...state.user });
    });
    onPeers && onPeers(list);
  };
  awareness.setLocalStateField("user", { name: user.name, color: colorFor(user.id), id: user.id, avatar: user.avatar });
  awareness.on("change", peers);

  // Comment threads, shared with everyone in the document
  const comments = ydoc.getMap("comments");
  const markRanges = (id) => {
    const ranges = [];
    editor.state.doc.descendants((node, pos) => {
      if (node.isText && node.marks.some((m) => m.type.name === "comment" && m.attrs.id === id)) ranges.push([pos, pos + node.nodeSize]);
    });
    return ranges;
  };
  const removeMark = (id) => {
    const type = editor.schema.marks.comment;
    const tr = editor.state.tr;
    for (const [from, to] of markRanges(id)) tr.removeMark(from, to, type.create({ id }));
    if (tr.docChanged) editor.view.dispatch(tr);
  };
  const commentApi = {
    map: comments,
    list: () => [...comments.values()].sort((a, b) => a.at - b.at),
    add(text) {
      const { from, to, empty } = editor.state.selection;
      if (empty || !text.trim()) return null;
      const id = uid();
      const quote = editor.state.doc.textBetween(from, to, " ").slice(0, 200);
      ydoc.transact(() => {
        editor.chain().focus().setMark("comment", { id }).run();
        comments.set(id, { id, text: text.trim(), quote, by: user.id, name: user.name, at: Date.now(), resolved: false, replies: [] });
      });
      return id;
    },
    reply(id, text) {
      const c = comments.get(id);
      if (c && text.trim()) comments.set(id, { ...c, replies: [...c.replies, { text: text.trim(), by: user.id, name: user.name, at: Date.now() }] });
    },
    resolve(id, resolved = true) {
      const c = comments.get(id);
      if (c) comments.set(id, { ...c, resolved, resolvedBy: resolved ? user.name : null });
    },
    remove(id) {
      removeMark(id);
      comments.delete(id);
    },
    focus(id) {
      const [first] = markRanges(id);
      if (!first) return;
      editor.chain().setTextSelection({ from: first[0], to: first[1] }).run();
      const el = element.querySelector(`[data-comment="${id}"]`);
      const scroller = el && el.closest(".doc-scroll");
      if (el && scroller) scroller.scrollTo({ top: scroller.scrollTop + el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 120, behavior: "smooth" });
    },
  };

  return {
    editor,
    ydoc,
    provider,
    meta,
    comments: commentApi,
    setMeta: (key, value) => meta.set(key, value),
    jump,
    // Replace the content with a Word file's (headings, lists, tables, images and formatting)
    async importDocx(arrayBuffer) {
      const { default: mammoth } = await import("mammoth");
      const result = await mammoth.convertToHtml({ arrayBuffer }, { styleMap: ["p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => h2:fresh"] });
      editor.commands.setContent(result.value || "<p></p>");
      return result.messages;
    },
    destroy: () => {
      editor.destroy();
      provider.destroy();
      ydoc.destroy();
    },
  };
}

// ---------- Static rendering (version previews and PDF export) ----------
function staticExtensions(ydoc) {
  return [
    StarterKit.configure({ undoRedo: false, heading: { levels: [1, 2, 3, 4] } }),
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    Highlight.configure({ multicolor: true }),
    ...TEXT_STYLE,
    Image.configure({ allowBase64: true }),
    Table,
    TableRow,
    TableHeader,
    TableCell,
    DocumentAttributes,
    PageBreak,
    ListBlock(() => {}),
    Collaboration.configure({ document: ydoc, field: "default" }),
  ];
}

// Turn Yjs state into ProseMirror JSON plus the document settings
export function readState(update) {
  const ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, update);
  const holder = document.createElement("div");
  const editor = new Editor({ element: holder, editable: false, extensions: staticExtensions(ydoc) });
  const json = editor.getJSON();
  const meta = ydoc.getMap("meta").toJSON();
  const outline = computeOutline(editor.state.doc, meta.numbering || "none");
  editor.destroy();
  return { json, meta, outline };
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const safeUrl = (u) => (/^(https?:|mailto:|#|\/(?!\/)|data:image\/(png|jpe?g|gif|webp|svg\+xml);)/i.test(String(u || "")) ? u : "#");

function marksToHtml(text, marks = []) {
  let html = escapeHtml(text);
  for (const m of marks) {
    if (m.type === "bold") html = `<strong>${html}</strong>`;
    else if (m.type === "italic") html = `<em>${html}</em>`;
    else if (m.type === "underline") html = `<u>${html}</u>`;
    else if (m.type === "strike") html = `<s>${html}</s>`;
    else if (m.type === "code") html = `<code>${html}</code>`;
    else if (m.type === "highlight") html = `<mark${m.attrs?.color ? ` style="background:${escapeHtml(m.attrs.color)}"` : ""}>${html}</mark>`;
    else if (m.type === "superscript") html = `<sup>${html}</sup>`;
    else if (m.type === "subscript") html = `<sub>${html}</sub>`;
    else if (m.type === "textStyle") {
      const a = m.attrs || {};
      const css = [a.color && `color:${a.color}`, a.fontFamily && `font-family:${a.fontFamily}`, a.fontSize && `font-size:${a.fontSize}`, a.lineHeight && `line-height:${a.lineHeight}`].filter(Boolean).map((x) => x.replace(/[<>"]/g, "")).join(";");
      if (css) html = `<span style="${escapeHtml(css)}">${html}</span>`;
    }
    else if (m.type === "link") html = `<a href="${escapeHtml(safeUrl(m.attrs.href))}">${html}</a>`;
  }
  return html;
}

// Print HTML: cover / front matter (roman page numbers) / main body (arabic from Chapter 1)
export function renderPrintHtml({ json, meta, outline }) {
  const labels = new Map(outline.headings.map((h) => [h.uid, h]));
  const captionLabels = new Map(outline.captions.map((c) => [c.uid, c]));
  const align = (a) => (a && a.textAlign && a.textAlign !== "left" ? ` style="text-align:${a.textAlign}"` : "");
  const inline = (content = []) => content.map((n) => (n.type === "text" ? marksToHtml(n.text, n.marks) : n.type === "hardBreak" ? "<br>" : "")).join("");

  const listHtml = (kind) => {
    const title = { contents: "Table of Contents", figures: "List of Figures", tables: "List of Tables" }[kind];
    const entries =
      kind === "contents"
        ? outline.headings.filter((h) => h.text.trim())
        : outline.captions.filter((c) => c.kind === (kind === "figures" ? "figure" : "table"));
    const items = entries
      .map((e) => {
        const num = kind === "contents" ? e.label : e.number;
        const cls = kind === "contents" ? `toc-l${e.level}${e.level === 1 || !e.numbered ? " toc-strong" : ""}` : "toc-l2 toc-cap";
        return `<li class="${cls}${e.front ? " toc-front" : ""}"><a href="#s-${e.uid}">${num ? `<span class="toc-num">${escapeHtml(num)}</span>` : ""}<span class="toc-text">${escapeHtml(e.text || "Untitled")}</span><span class="toc-dots"></span></a></li>`;
      })
      .join("");
    return `<nav class="toc-print" data-kind="${kind}"><p class="toc-title">${title}</p><ol>${items}</ol></nav>`;
  };

  const block = (n) => {
    const a = n.attrs || {};
    switch (n.type) {
      case "paragraph": {
        const cap = a.kind === "figure" || a.kind === "table" ? captionLabels.get(a.uid) : null;
        const id = a.uid ? ` id="s-${a.uid}"` : "";
        if (cap) return `<p class="caption"${id}${align(a)}><strong>${escapeHtml(cap.label)}</strong> ${inline(n.content)}</p>`;
        return `<p${a.kind ? ` class="k-${a.kind}"` : ""}${align(a)}>${inline(n.content) || "&nbsp;"}</p>`;
      }
      case "heading": {
        const h = labels.get(a.uid);
        const label = h && h.label ? `<span class="num">${escapeHtml(h.label)}</span> ` : "";
        const cls = [a.numbered === false ? "unnumbered" : "", a.level === 1 && a.numbered !== false && meta.numbering === "chapters" ? "chapter" : ""].filter(Boolean).join(" ");
        return `<h${a.level} id="s-${a.uid}"${cls ? ` class="${cls}"` : ""}${align(a)}>${label}${inline(n.content)}</h${a.level}>`;
      }
      case "bulletList": return `<ul>${(n.content || []).map(block).join("")}</ul>`;
      case "orderedList": return `<ol start="${a.start || 1}">${(n.content || []).map(block).join("")}</ol>`;
      case "listItem": return `<li>${(n.content || []).map(block).join("")}</li>`;
      case "blockquote": return `<blockquote>${(n.content || []).map(block).join("")}</blockquote>`;
      case "codeBlock": return `<pre><code>${escapeHtml((n.content || []).map((t) => t.text).join(""))}</code></pre>`;
      case "horizontalRule": return "<hr>";
      case "image": return `<figure class="img"><img src="${escapeHtml(safeUrl(a.src))}" alt="${escapeHtml(a.alt || "")}"></figure>`;
      case "pageBreak": return `<div class="page-break"></div>`;
      case "tocBlock": return listHtml(a.kind);
      case "table":
        return `<table>${(n.content || []).map((row) => `<tr>${(row.content || []).map((cell) => {
          const tag = cell.type === "tableHeader" ? "th" : "td";
          return `<${tag}${cell.attrs?.colspan > 1 ? ` colspan="${cell.attrs.colspan}"` : ""}>${(cell.content || []).map(block).join("")}</${tag}>`;
        }).join("")}</tr>`).join("")}</table>`;
      default: return "";
    }
  };

  // Split into cover (before the first page break, when the document has one) / front matter / main body
  const nodes = json.content || [];
  // The cover is everything up to the last page break before the first heading (title pages have no page numbers)
  let coverEnd = -1;
  if (meta.cover) {
    const firstHeading = nodes.findIndex((n) => n.type === "heading");
    for (let i = 0; i < (firstHeading === -1 ? nodes.length : firstHeading); i++) if (nodes[i].type === "pageBreak") coverEnd = i;
  }
  const firstChapter = meta.numbering && meta.numbering !== "none"
    ? nodes.findIndex((n, i) => i > coverEnd && n.type === "heading" && n.attrs.level === 1 && n.attrs.numbered !== false)
    : -1;
  const cover = coverEnd > 0 ? nodes.slice(0, coverEnd) : [];
  const frontStart = coverEnd > 0 ? coverEnd + 1 : 0;
  const front = firstChapter > -1 ? nodes.slice(frontStart, firstChapter) : [];
  const main = firstChapter > -1 ? nodes.slice(firstChapter) : nodes.slice(frontStart);
  const section = (cls, list) => (list.length ? `<section class="${cls}">${list.map(block).join("")}</section>` : "");
  return section("cover", cover) + section("front", front) + section("main", main);
}

export { ASHESI_TEMPLATE, PROPOSAL_TEMPLATE };
