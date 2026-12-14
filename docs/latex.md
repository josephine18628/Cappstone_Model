# LaTeX editor

Kowari has a collaborative LaTeX editor (`/tex?id=`), like Overleaf, next to the rich-text documents. Start one from **Documents**:

| Template | What you get |
| --- | --- |
| **Ashesi report in LaTeX** (`latex-ashesi`) | The Ashesi applied project / thesis layout. It has two title pages with the logo, a declaration, an abstract and keywords, contents, lists of figures and tables, abbreviations, and roman page numbers for the front matter. Chapters are headed "Chapter 1:" and start arabic numbering. There are separate chapter files (`chapters/introduction.tex`, `chapters/requirements.tex`), BibTeX references with IEEE style, and appendices. Your name and title are filled in. |
| **IEEE paper** (`latex-ieee`) | An IEEE conference paper using the official `IEEEtran` class: title, author block, abstract, index terms, roman-numbered sections, a results table, a numbered equation and IEEE references. |
| **LaTeX article** (`latex-article`) | A plain article with a bibliography. |

## Editing together

- The project's files live in the document's live room (`kowari-collab`), the same Yjs and Durable Object setup as rich documents. Text files are `Y.Text` entries in `ydoc.getMap("files")`; images are `{ url }` links or `{ data }` base64 (up to 1.5 MB). Everyone editing sees each other's cursors and selections (`y-codemirror.next`), and access is the same as for documents (the owner, plus teammates on the document's project).
- The editor is **CodeMirror 6**, with:
  - LaTeX highlighting, bracket matching, folding and search
  - autocomplete for common commands (`\section`, figure and table environments and more)
  - `\cite{` keys read from the `.bib` files
  - `\ref{` labels and `\input{` file names
- The left panel lists files (new file, upload or link an image, rename, set the main file, delete) and an **outline** of chapters and sections that follows `\input` files.

## Compiling

- The PDF rebuilds about 2.5 seconds after you stop typing (the Auto switch turns this off). Ctrl/⌘ + S or Ctrl/⌘ + Enter compiles at once. The preview is drawn with pdf.js and keeps your place and zoom.
- `POST /api/documents/:id/compile` takes the project's files and compiles them with **LaTeX-on-HTTP** (YtoTech; a full TeX Live with latexmk, so BibTeX and multiple passes just work). Identical inputs are served from the edge cache. The limit is 240 compiles an hour per person.
- When the build fails, the log is parsed into errors with file and line (`lib/latex.js`, `parseLog`). They're listed under the PDF and marked in the editor gutter, and clicking one jumps to the line. "File not found" errors point at the `\usepackage` or `\input` that asked for the file. Undefined citations and references are listed too.

Pages Functions can't run TeX themselves, so the compile happens on that external service. If it's down, editing still works and the PDF updates once it's back.

## Agents

Through MCP, agents can:
- create LaTeX projects from these templates (`create_document`)
- read their files (`read_document` with `file`)
- write a file in full or append to it, and add images by link (`write_latex_file`)
- build the project and get its errors back (`compile_latex`)

Edits go through the live room, so they appear at once for anyone with the project open.

Tests: `tests/latex.test.js` covers request validation, log parsing, templates and the room's file operations; `tests/mcp.test.js` covers the agent flow.
