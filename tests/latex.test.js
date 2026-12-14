import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRequest, parseLog, safePath } from "../lib/latex.js";
import { TEX_TEMPLATES } from "../editor/tex-templates.js";
import * as Y from "../collab/node_modules/yjs/dist/yjs.mjs";
import { applyEdit, readFiles } from "../collab/content.js";

test("buildRequest validates files and marks the main one", () => {
  assert.match(buildRequest({ files: [] }).error, /between 1 and/);
  assert.match(buildRequest({ files: [{ path: "../etc/passwd", content: "x" }] }).error, /valid file name/);
  assert.match(buildRequest({ files: [{ path: "evil.sh", content: "x" }] }).error, /text file/);
  assert.match(buildRequest({ files: [{ path: "a.png", url: "http://x.org/a.png" }, { path: "main.tex", content: "x" }] }).error, /https/);
  assert.match(buildRequest({ files: [{ path: "other.tex", content: "x" }], main: "main.tex" }).error, /main file/);
  const ok = buildRequest({ files: [{ path: "main.tex", content: "\\documentclass{article}" }, { path: "chapters/a.tex", content: "x" }, { path: "images/logo.png", url: "https://k.test/logo.png" }, { path: "images/p.png", data: "iVBOR" }], compiler: "evil" });
  assert.equal(ok.body.compiler, "pdflatex");
  assert.deepEqual(ok.body.resources.map((r) => [r.path, !!r.main, r.url ? "url" : r.file ? "file" : "content"]), [["main.tex", true, "content"], ["chapters/a.tex", false, "content"], ["images/logo.png", false, "url"], ["images/p.png", false, "file"]]);
  assert.ok(safePath("chapters/intro.tex") && !safePath("a/../b.tex") && !safePath("/abs.tex"));
});

test("parseLog finds errors with their file and line, under the real main file name", () => {
  const log = [
    "(./__main_document__.tex",
    "! LaTeX Error: File `nonexistentpkgxyz.sty' not found.",
    "",
    "Type X to quit or <RETURN> to proceed,",
    "./__main_document__.tex:3: Emergency stop.",
    "./__main_document__.tex:3:  ==> Fatal error occurred, no output PDF file produced!",
    "./chapters/introduction.tex:12: Undefined control sequence.",
    "l.12 \\foo",
    "LaTeX Warning: Citation `smith2020' on page 3 undefined on input line 40.",
  ].join("\n");
  assert.deepEqual(parseLog(log, "main.tex"), [
    { file: "main.tex", line: 3, message: "LaTeX Error: File `nonexistentpkgxyz.sty' not found." },
    { file: "chapters/introduction.tex", line: 12, message: "Undefined control sequence. \\foo" },
    { file: "main.tex", line: 40, message: "Citation “smith2020” is undefined" },
  ]);
});

test("templates produce the expected files", () => {
  const ashesi = TEX_TEMPLATES["latex-ashesi"].files({ name: "Ama & Co", title: "Tutor_50%", year: 2027 });
  assert.deepEqual(Object.keys(ashesi).sort(), ["ashesi-logo.png", "chapters/introduction.tex", "chapters/requirements.tex", "main.tex", "references.bib"]);
  assert.match(ashesi["main.tex"], /\\newcommand\{\\authorname\}\{Ama \\& Co\}/, "special characters are escaped");
  assert.match(ashesi["main.tex"], /\\newcommand\{\\projecttitle\}\{Tutor\\_50\\%\}/);
  assert.match(ashesi["main.tex"], /\\input\{chapters\/introduction\}/);
  assert.match(ashesi["ashesi-logo.png"].url, /^https:\/\/.+ashesi-logo\.png$/);
  assert.match(TEX_TEMPLATES["latex-ieee"].files({ name: "A", title: "B" })["main.tex"], /\\documentclass\[conference\]\{IEEEtran\}/);
});

test("collab room file operations: init once, minimal replace, append, delete (not the main file)", () => {
  const doc = new Y.Doc();
  assert.deepEqual(applyEdit(doc, { op: "latex_init", files: { "main.tex": "hello world", "logo.png": { url: "https://x/l.png" } }, main: "main.tex", template: "latex-article" }), { ok: true });
  assert.deepEqual(applyEdit(doc, { op: "latex_init", files: { "main.tex": "overwritten?" } }), { ok: true, already: true });
  const ytext = doc.getMap("files").get("main.tex");
  applyEdit(doc, { op: "set_file", path: "main.tex", text: "hello brave world" });
  assert.equal(doc.getMap("files").get("main.tex"), ytext, "the same shared text is edited in place");
  applyEdit(doc, { op: "set_file", path: "main.tex", text: "!", append: true });
  applyEdit(doc, { op: "set_file", path: "chapters/b.tex", text: "B" });
  assert.deepEqual(readFiles(doc), { "main.tex": { text: "hello brave world!" }, "logo.png": { url: "https://x/l.png" }, "chapters/b.tex": { text: "B" } });
  assert.match(applyEdit(doc, { op: "delete_file", path: "main.tex" }).error, /main file/);
  assert.match(applyEdit(doc, { op: "set_file", path: "../x.tex", text: "" }).error, /file name/);
  assert.deepEqual(applyEdit(doc, { op: "delete_file", path: "chapters/b.tex" }), { ok: true });
});
