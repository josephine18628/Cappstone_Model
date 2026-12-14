// LaTeX projects: compiling through LaTeX-on-HTTP (a full TeX Live; https://github.com/YtoTech/latex-on-http)
// and turning its log into errors the editor can point at.
export const COMPILE_URL = "https://latex.ytotech.com/builds/sync";
export const COMPILERS = ["pdflatex", "xelatex", "lualatex"];
export const MAX_FILES = 80;
export const MAX_BYTES = 6 * 1024 * 1024;
const TEXT = /\.(tex|bib|bst|cls|sty|bbx|cbx|txt|csv|dat|tikz|def|cfg|clo)$/i;
const IMAGE = /\.(png|jpe?g|pdf|eps|svg)$/i;
export const safePath = (p) => typeof p === "string" && p.length <= 160 && /^[\w.-]+(\/[\w.-]+)*$/.test(p) && !p.split("/").some((s) => s === ".." || s === ".");

// Validate the files the editor sends and shape them for the compiler. Returns { body } or { error }.
export function buildRequest(input) {
  const files = Array.isArray(input && input.files) ? input.files : [];
  const main = String((input && input.main) || "main.tex");
  if (!files.length || files.length > MAX_FILES) return { error: `A project needs between 1 and ${MAX_FILES} files.` };
  let bytes = 0;
  const resources = [];
  for (const f of files) {
    if (!f || !safePath(f.path)) return { error: `“${f && f.path}” isn't a valid file name.` };
    if (typeof f.content === "string") {
      if (!TEXT.test(f.path)) return { error: `“${f.path}” isn't a text file LaTeX can read.` };
      bytes += f.content.length;
      resources.push({ path: f.path, content: f.content, ...(f.path === main ? { main: true } : {}) });
    } else if (typeof f.url === "string") {
      if (!/^https:\/\//.test(f.url) || !IMAGE.test(f.path)) return { error: `“${f.path}” must be an image with an https link.` };
      resources.push({ path: f.path, url: f.url });
    } else if (typeof f.data === "string") {
      if (!IMAGE.test(f.path)) return { error: `“${f.path}” isn't an image.` };
      bytes += f.data.length * 0.75;
      resources.push({ path: f.path, file: f.data });
    } else return { error: `“${f.path}” is empty.` };
  }
  if (bytes > MAX_BYTES) return { error: "This project is too large to compile (6 MB of files at most)." };
  if (!resources.some((r) => r.main)) return { error: `The main file “${main}” isn't in the project.` };
  const compiler = COMPILERS.includes(input.compiler) ? input.compiler : "pdflatex";
  return { body: { compiler, resources } };
}

// Errors from a pdfLaTeX/latexmk log: [{ file, line, message }], with the main file's real name
export function parseLog(log, main = "main.tex") {
  const out = [];
  const seen = new Set();
  const lines = String(log || "").split("\n");
  let pending = null;
  const rename = (f) => f.replace(/^\.\//, "").replace(/^__main_document__\.tex$/, main);
  const add = (file, line, message) => {
    message = message.replace(/\s+/g, " ").trim();
    if (!message || /==> Fatal error occurred/.test(message)) return;
    const key = `${file}:${line}:${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ file, line, message });
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const fl = /^(\.?\/?[^\s:()]+\.(?:tex|sty|cls|bib)):(\d+): (.*)$/.exec(l);
    if (fl) {
      const message = /^(Emergency stop|Undefined control sequence)?\.?$/.test(fl[3]) && pending ? pending : fl[3] + (/Undefined control sequence/.test(fl[3]) && lines[i + 1] ? " " + lines[i + 1].replace(/^l\.\d+\s*/, "").trim() : "");
      add(rename(fl[1]), Number(fl[2]), message);
      pending = null;
      continue;
    }
    const bang = /^! (.*)$/.exec(l);
    if (bang) {
      pending = bang[1];
      const at = lines.slice(i + 1, i + 8).map((x) => /^l\.(\d+)/.exec(x)).find(Boolean);
      if (at && !lines.slice(i + 1, i + 8).some((x) => /^\.?\/?[^\s:]+\.tex:\d+:/.test(x))) { add(main, Number(at[1]), pending); pending = null; }
    }
  }
  if (pending) add(main, null, pending);
  // Citation and reference problems are warnings, but they're what students most need to see
  for (const m of String(log || "").matchAll(/(?:LaTeX|Package natbib) Warning: (Citation|Reference) [`'](.+?)' on page \d+ undefined on input line (\d+)/g)) add(main, Number(m[3]), `${m[1]} “${m[2]}” is undefined`);
  return out.slice(0, 50);
}
