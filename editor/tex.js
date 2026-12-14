// Collaborative LaTeX editor: CodeMirror 6 on a shared Yjs document (the same live room as rich
// documents). The project's files live in ydoc.getMap("files"): text files are Y.Text, images are
// { url } or { data, type } (base64). ydoc.getMap("meta") holds { initialized, main, template }.
import * as Y from "yjs";
import YProvider from "y-partyserver/provider";
import { yCollab, yUndoManagerKeymap } from "y-codemirror.next";
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, dropCursor, rectangularSelection, crosshairCursor, highlightSpecialChars } from "@codemirror/view";
import { EditorState, Compartment } from "@codemirror/state";
import { defaultKeymap, indentWithTab } from "@codemirror/commands";
import { StreamLanguage, syntaxHighlighting, HighlightStyle, bracketMatching, foldGutter, indentOnInput, foldKeymap } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { search, searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { linter, lintGutter, setDiagnostics } from "@codemirror/lint";
import { TEX_TEMPLATES } from "./tex-templates.js";

const COLORS = ["#4928fd", "#e5484d", "#18b170", "#d99a06", "#2a6fb8", "#ba81ee", "#f4889a", "#0f7d4f"];
// Syntax colours come from CSS variables (app.css), so they follow the light and dark themes
const texHighlight = HighlightStyle.define([
  { tag: t.tagName, color: "var(--tex-cmd)" },
  { tag: t.keyword, color: "var(--tex-kw)" },
  { tag: [t.atom, t.bool], color: "var(--tex-atom)" },
  { tag: t.number, color: "var(--tex-num)" },
  { tag: t.comment, color: "var(--tex-comment)", fontStyle: "italic" },
  { tag: t.bracket, color: "var(--tex-bracket)" },
  { tag: [t.special(t.variableName), t.variableName], color: "var(--tex-math)" },
  { tag: t.string, color: "var(--tex-atom)" },
  { tag: t.invalid, color: "var(--fu-negative-text)" },
]);

const colorFor = (id) => COLORS[[...String(id)].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length];
const isText = (v) => v instanceof Y.Text;

// Commands offered as you type "\"
const COMMANDS = [
  ["section{}", "Section"], ["subsection{}", "Subsection"], ["subsubsection{}", "Subsubsection"], ["chapter{}", "Chapter"], ["paragraph{}", "Paragraph"],
  ["textbf{}", "Bold"], ["textit{}", "Italic"], ["emph{}", "Emphasis"], ["underline{}", "Underline"], ["texttt{}", "Monospace"],
  ["cite{}", "Citation"], ["ref{}", "Reference"], ["eqref{}", "Equation reference"], ["label{}", "Label"], ["footnote{}", "Footnote"], ["url{}", "URL"], ["href{}{}", "Link"],
  ["includegraphics[width=\\linewidth]{}", "Image"], ["input{}", "Include a file"], ["caption{}", "Caption"], ["centering", "Centre"],
  ["begin{itemize}\n  \\item \n\\end{itemize}", "Bulleted list"], ["begin{enumerate}\n  \\item \n\\end{enumerate}", "Numbered list"],
  ["begin{figure}[ht]\n  \\centering\n  \\includegraphics[width=0.8\\linewidth]{}\n  \\caption{}\n  \\label{fig:}\n\\end{figure}", "Figure"],
  ["begin{table}[ht]\n  \\centering\n  \\caption{}\n  \\label{tab:}\n  \\begin{tabular}{ll}\n    \\toprule\n    A & B \\\\\n    \\midrule\n    1 & 2 \\\\\n    \\bottomrule\n  \\end{tabular}\n\\end{table}", "Table"],
  ["begin{equation}\n  \n  \\label{eq:}\n\\end{equation}", "Equation"], ["begin{align}\n  \n\\end{align}", "Aligned equations"],
  ["frac{}{}", "Fraction"], ["sqrt{}", "Square root"], ["sum_{}^{}", "Sum"], ["int_{}^{}", "Integral"], ["alpha", "α"], ["beta", "β"], ["lambda", "λ"], ["mu", "μ"], ["sigma", "σ"],
  ["item ", "List item"], ["newpage", "New page"], ["clearpage", "Clear page"], ["tableofcontents", "Contents"], ["bibliography{references}", "Bibliography"], ["bibliographystyle{IEEEtran}", "Bibliography style"],
];

function bibKeys(files) {
  const keys = [];
  files.forEach((v, path) => {
    if (!/\.bib$/i.test(path) || !isText(v)) return;
    for (const m of v.toString().matchAll(/@\w+\s*\{\s*([^,\s]+)\s*,[\s\S]*?title\s*=\s*[{"]+([^}"]*)/g)) keys.push({ key: m[1], title: m[2] });
  });
  return keys;
}
function labels(files) {
  const out = [];
  files.forEach((v, path) => { if (/\.tex$/i.test(path) && isText(v)) for (const m of v.toString().matchAll(/\\label\{([^}]+)\}/g)) out.push({ label: m[1], path }); });
  return out;
}

function completer(files) {
  return (ctx) => {
    // Inside \cite{…}, \ref{…} or \input{…}
    const arg = ctx.matchBefore(/\\(cite[pt]?|citep|citet|ref|eqref|autoref|cref|input|include|includegraphics)(\[[^\]]*\])?\{[^}]*$/);
    if (arg) {
      const cmd = /\\(\w+)/.exec(arg.text)[1];
      const from = arg.from + arg.text.lastIndexOf("{") + 1;
      const word = ctx.matchBefore(/[^{},\s]*$/);
      const start = word ? word.from : from;
      let options = [];
      if (/cite/.test(cmd)) options = bibKeys(files).map((b) => ({ label: b.key, detail: b.title.slice(0, 60), type: "constant" }));
      else if (/ref/.test(cmd)) options = labels(files).map((l) => ({ label: l.label, detail: l.path, type: "variable" }));
      else if (/input|include$/.test(cmd)) files.forEach((v, p) => { if (/\.tex$/i.test(p)) options.push({ label: p.replace(/\.tex$/, ""), type: "text" }); });
      else files.forEach((v, p) => { if (!isText(v)) options.push({ label: p, type: "text" }); });
      return { from: start, options, validFor: /^[^{},\s]*$/ };
    }
    const cmd = ctx.matchBefore(/\\[a-zA-Z]*/);
    if (!cmd || (cmd.from === cmd.to && !ctx.explicit)) return null;
    return {
      from: cmd.from + 1,
      options: COMMANDS.map(([text, detail]) => ({
        label: text.split(/[{[\n ]/)[0], detail, type: "keyword",
        apply: (view, completion, from, to) => {
          const cursor = text.indexOf("{}") > -1 ? text.indexOf("{}") + 1 : text.indexOf("\n  \n") > -1 ? text.indexOf("\n  \n") + 3 : text.length;
          view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + cursor } });
        },
      })),
      validFor: /^[a-zA-Z]*$/,
    };
  };
}

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "14px", backgroundColor: "var(--fu-surface)" },
  ".cm-scroller": { fontFamily: "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace", lineHeight: "1.6" },
  ".cm-content": { padding: "12px 0", caretColor: "var(--fu-ink)" },
  ".cm-gutters": { backgroundColor: "var(--fu-sunken)", color: "var(--fu-faint)", border: "none", borderRight: "1px solid var(--fu-line)" },
  ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--fu-accent) 5%, transparent)" },
  ".cm-activeLineGutter": { backgroundColor: "color-mix(in srgb, var(--fu-accent) 9%, transparent)", color: "var(--fu-ink)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "color-mix(in srgb, var(--fu-accent) 22%, transparent) !important" },
  ".cm-ySelectionInfo": { fontFamily: "Geist, system-ui, sans-serif", fontSize: "11px", padding: "1px 5px", borderRadius: "4px", opacity: "1", top: "-1.3em" },
  ".cm-tooltip-autocomplete": { borderRadius: "10px", overflow: "hidden" },
});

export function mountTex({ element, docId, user, template, ownerName, title, onStatus, onFiles, onPeers, onMeta, onCompileRequest }) {
  const ydoc = new Y.Doc();
  const files = ydoc.getMap("files");
  const meta = ydoc.getMap("meta");
  const provider = new YProvider(location.host, docId, ydoc, { prefix: `/api/documents/${encodeURIComponent(docId)}/live` });
  const color = colorFor(user.id);
  provider.awareness.setLocalStateField("user", { name: user.name, color, colorLight: color + "33", id: user.id, avatar: user.avatar });

  let view = null;
  let current = null;
  const diagnostics = {};
  const undo = {};
  const lintComp = new Compartment();

  function open(path) {
    const ytext = files.get(path);
    if (!isText(ytext)) return false;
    current = path;
    undo[path] = undo[path] || new Y.UndoManager(ytext);
    const state = EditorState.create({
      doc: ytext.toString(),
      extensions: [
        lineNumbers(), highlightActiveLineGutter(), highlightSpecialChars(), foldGutter(), drawSelection(), dropCursor(), indentOnInput(),
        bracketMatching(), closeBrackets(), rectangularSelection(), crosshairCursor(), highlightActiveLine(), highlightSelectionMatches(),
        EditorView.lineWrapping,
        /\.bib$/i.test(path) ? [] : StreamLanguage.define(stex),
        syntaxHighlighting(texHighlight),
        search({ top: true }),
        autocompletion({ override: [completer(files)], activateOnTyping: true }),
        lintGutter(), lintComp.of(linter(() => diagnostics[path] || [], { delay: 0 })),
        keymap.of([
          { key: "Mod-s", preventDefault: true, run: () => { onCompileRequest && onCompileRequest(); return true; } },
          { key: "Mod-Enter", preventDefault: true, run: () => { onCompileRequest && onCompileRequest(); return true; } },
          ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...foldKeymap, ...completionKeymap, ...yUndoManagerKeymap, indentWithTab,
        ]),
        yCollab(ytext, provider.awareness, { undoManager: undo[path] }),
        theme,
      ],
    });
    if (view) view.setState(state);
    else view = new EditorView({ state, parent: element });
    applyDiagnostics();
    return true;
  }

  // Errors from the last compile, as squiggles and gutter markers in the open file
  function applyDiagnostics() {
    if (!view || !current) return;
    const doc = view.state.doc;
    const list = (diagnostics[current] || []).filter((d) => d.line && d.line <= doc.lines).map((d) => {
      const line = doc.line(d.line);
      return { from: line.from, to: Math.max(line.from, line.to), severity: d.severity || "error", message: d.message };
    });
    view.dispatch(setDiagnostics(view.state, list));
  }

  function emitFiles() {
    const list = [];
    files.forEach((v, path) => list.push({ path, kind: isText(v) ? "text" : "image", size: isText(v) ? v.length : (v.data || "").length * 0.75 }));
    list.sort((a, b) => (a.path.includes("/") - b.path.includes("/")) || a.path.localeCompare(b.path));
    onFiles && onFiles(list, current);
  }
  files.observe(emitFiles);
  files.observeDeep((events) => { if (events.some((e) => e.target instanceof Y.Text)) onOutline(); });
  meta.observe(() => onMeta && onMeta(meta.toJSON()));
  const outlineCbs = [];
  function onOutline() { outlineCbs.forEach((cb) => cb(outline())); }

  function outline() {
    const out = [];
    const walk = (path, depth) => {
      const t = files.get(path);
      if (!isText(t) || depth > 5) return;
      t.toString().split("\n").forEach((line, i) => {
        if (/^\s*%/.test(line)) return;
        const h = /\\(part|chapter|section|subsection|subsubsection)\*?\{([^}]*)\}/.exec(line);
        if (h) out.push({ level: { part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4 }[h[1]], text: h[2], path, line: i + 1 });
        const inc = /\\(?:input|include)\{([^}]+)\}/.exec(line);
        if (inc) walk(/\.tex$/.test(inc[1]) ? inc[1] : inc[1] + ".tex", depth + 1);
      });
    };
    walk(meta.get("main") || "main.tex", 0);
    return out;
  }

  provider.on("status", ({ status }) => onStatus && onStatus(status));
  provider.on("sync", (synced) => {
    if (!synced) return;
    onStatus && onStatus("synced");
    // First open of a new project: write its template files once
    if (!meta.get("initialized")) {
      ydoc.transact(() => {
        if (meta.get("initialized")) return;
        const t = TEX_TEMPLATES[template] || TEX_TEMPLATES["latex-article"];
        const made = t.files({ name: ownerName || user.name, title, year: new Date().getFullYear() + (new Date().getMonth() > 6 ? 1 : 0) });
        for (const [path, value] of Object.entries(made)) {
          if (typeof value === "string") { const y = new Y.Text(); y.insert(0, value); files.set(path, y); }
          else files.set(path, value);
        }
        meta.set("main", t.main);
        meta.set("template", template);
        meta.set("initialized", true);
      });
    }
    emitFiles();
    onMeta && onMeta(meta.toJSON());
    if (!current) open(files.has(meta.get("main") || "main.tex") ? meta.get("main") || "main.tex" : [...files.keys()].find((p) => isText(files.get(p))));
    onOutline();
  });

  const peers = () => {
    const list = [];
    provider.awareness.getStates().forEach((s, id) => { if (id !== provider.awareness.clientID && s.user) list.push({ clientId: id, ...s.user }); });
    onPeers && onPeers(list);
  };
  provider.awareness.on("change", peers);

  return {
    open,
    current: () => current,
    meta: () => meta.toJSON(),
    files: () => { const l = []; files.forEach((v, p) => l.push(p)); return l; },
    // Everything the compiler needs
    snapshot() {
      const out = [];
      files.forEach((v, path) => {
        if (isText(v)) out.push({ path, content: v.toString() });
        else if (v && v.url) out.push({ path, url: v.url });
        else if (v && v.data) out.push({ path, data: v.data });
      });
      return { files: out, main: meta.get("main") || "main.tex" };
    },
    createFile(path, content = "") {
      if (files.has(path)) return false;
      const y = new Y.Text();
      y.insert(0, content);
      files.set(path, y);
      return true;
    },
    addImage(path, value) { files.set(path, value); },
    renameFile(from, to) {
      const v = files.get(from);
      if (!v || files.has(to)) return false;
      ydoc.transact(() => {
        if (isText(v)) { const y = new Y.Text(); y.insert(0, v.toString()); files.set(to, y); } else files.set(to, v);
        files.delete(from);
        if (meta.get("main") === from) meta.set("main", to);
      });
      if (current === from) open(to);
      return true;
    },
    deleteFile(path) {
      if (meta.get("main") === path) return false;
      files.delete(path);
      if (current === path) open(meta.get("main") || "main.tex");
      return true;
    },
    setMain(path) { meta.set("main", path); },
    setErrors(list) {
      for (const k of Object.keys(diagnostics)) delete diagnostics[k];
      for (const e of list) (diagnostics[e.file] = diagnostics[e.file] || []).push(e);
      applyDiagnostics();
    },
    goTo(path, line) {
      if (path !== current && !open(path)) return;
      const doc = view.state.doc;
      const l = doc.line(Math.max(1, Math.min(line || 1, doc.lines)));
      view.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: "center" }) });
      view.focus();
    },
    insert(text) { if (!view) return; const r = view.state.selection.main; view.dispatch({ changes: { from: r.from, to: r.to, insert: text }, selection: { anchor: r.from + text.length } }); view.focus(); },
    outline,
    onOutline(cb) { outlineCbs.push(cb); },
    wordCount() { let n = 0; files.forEach((v, p) => { if (/\.tex$/i.test(p) && isText(v)) n += (v.toString().replace(/%.*$/gm, "").replace(/\\[a-zA-Z]+\*?(\[[^\]]*\])?/g, " ").match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length; }); return n; },
    focus() { view && view.focus(); },
    destroy() { provider.destroy(); view && view.destroy(); },
  };
}

export { TEX_TEMPLATES };
