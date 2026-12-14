# Spreadsheets

An Excel-style spreadsheet that lives with a project's documents. Everyone on the project edits it at the same time; each person's selection shows in their colour, and agents (MCP) can read and write it too.

Open one from **Documents**, or open a dataset's file directly: on a dataset page, CSV and Excel (.xlsx and older .xls) files have an **Open** button (and World Bank indicators an **Open in spreadsheet** button) that creates a spreadsheet with every row of the file, plus a **Source** sheet with the dataset, publisher, licence, link and date, for citing it. Kowari fetches the file from the source's site (only files the dataset itself lists, up to 30 MB, 60 an hour per person).

From Documents: **Blank spreadsheet**, one of the templates (**Project budget**, **Survey results**, **Experiment log**, **Project plan**), or **Import Excel or CSV**. Spreadsheets open at `/sheet?id=…` and are gated by the **Spreadsheets** feature (Admin → Roles).

## What it does

- **Formulas**: 460+ Excel functions, with Excel's results and error codes (`#DIV/0!`, `#N/A`, `#NAME?`, `#REF!`, `#VALUE!`, `#SPILL!`, `#CIRC!`). Lookups (`XLOOKUP`, `XMATCH`, `VLOOKUP`, `INDEX`/`MATCH`), conditional maths (`SUMIFS`, `COUNTIFS`, `AVERAGEIFS`, `MAXIFS`, wildcards like `"D*"`), statistics (`STDEV.S`, `CORREL`, `T.TEST`…), dates, text, finance, `OFFSET` and `INDIRECT`. Dynamic arrays (`FILTER`, `SORT`, `SORTBY`, `UNIQUE`, `SEQUENCE`, `TRANSPOSE`, `{1,2}+1`, `(A1:A9="x")*B1:B9`) spill into the cells beside them. References to other sheets are written `'Sheet name'!A1`.
- **Typing**: numbers, `12%`, `GH₵1,200` (also `$`, `€`, `£`, `₦`), dates day first (`14/12/2026`, `14 Dec 2026`), times (`2:30 PM`). Each is stored as typed and gets a matching number format. Start with `'` to keep something as text (`'0244123456`).
- **While typing a formula**: function suggestions with what each does, the arguments of the function you're in, coloured outlines on the cells it refers to, click or arrow to cells to insert them, F4 to cycle `$A$1`. Missing `)` are closed for you.
- **Formatting**: number formats (and custom Excel codes), fonts and sizes, bold/italic/underline/strikethrough, text and fill colours, borders, alignment, wrap, indent, merge, format painter.
- **Structure**: insert/delete/hide rows and columns (formulas everywhere follow, as in Excel), resize by dragging or double-click to fit, freeze panes, several sheets (add, rename, duplicate, colour, hide, reorder by dragging, delete).
- **Data**: sort, filter (per-column value lists), find and replace (values or formulas, one sheet or all), conditional formatting (greater/less/between/equal, text contains, empty, errors, top/bottom N, above/below average, duplicates, custom formula, colour scales, data bars), dropdown lists (from a list or a range), notes, links.
- **Fill handle**: drag to continue a series (1, 2 → 3, 4; Mon → Tue; Jan 2027 → Feb 2027; `Item 1` → `Item 2`; dates; trends) or copy formulas with moving references. Double-click it to fill down beside your data. Ctrl/⌘ + D and R fill down and right.
- **Clipboard**: copy/paste within Kowari keeps formulas (their references move); cut and paste moves cells and updates formulas that pointed at them. Pasting from Excel, Google Sheets or a web table keeps bold, colours and alignment. Paste special: values only or formatting only.
- **Charts**: column, bar, line, area, pie, doughnut and scatter, from any range (join areas with commas: `A1:A10,D1:D10`). They update when the data changes, for everyone; drag to move, drag the corner to resize, download as PNG. Colours are a fixed, colour-blind-checked order.
- **Scrolling** moves by whole rows and columns, like Excel, so nothing is left half-hidden under frozen rows; charts slide under frozen rows and columns.
- **Status bar**: sum, average, min, max and count of the selection (click one to copy it), and zoom.
- **History**: versions are saved automatically after a pause in editing, or with **Save version**. Preview any version as a table and restore it; restoring keeps the current state as a version and is itself undoable.
- **Excel and CSV**: download the whole workbook as `.xlsx` (formulas with their results, formats, merges, widths, frozen panes, notes, dropdowns, conditional formatting, filters, tab colours and charts, which stay linked to their cells in Excel, LibreOffice and Google Sheets) or a sheet as CSV. Import `.xlsx`, older `.xls` (converted with SheetJS) or CSV, as new sheets or to replace the spreadsheet (what was there is saved as a version first); you can also drop a file onto the page. Charts in imported Excel files (column, bar, line, area, pie, doughnut, scatter) become live Kowari charts. Images in imported files are left out; Kowari says so when it happens.
- Keyboard shortcuts are listed in the editor (the keyboard button, or Ctrl/⌘ + /).

## For agents (MCP)

| Tool | What it does |
| --- | --- |
| `create_spreadsheet` | A new spreadsheet, blank, from a template (`sheet-budget`, `sheet-survey`, `sheet-data`, `sheet-plan`) or from `sheets: [{ name, rows }]` |
| `read_spreadsheet` | Every sheet (or one, or a range) as rows of calculated values, with `formulas: true` for the formulas, plus the charts |
| `write_cells` | Values and formulas, as a block of rows from `start` or as `cells: [{ ref, value }]`; returns what the written cells now show and any formula errors |
| `change_sheet` | Add, rename or delete sheets; insert or delete rows and columns; clear or format a range |
| `add_chart` | A live chart of a range |

Edits go through the document's live room, so they appear immediately for anyone with it open and land in its history, attributed to "Name (via Agent)".

## How it's built

- `lib/sheets/model.js`: the workbook as a Yjs document (`ydoc.getMap("workbook")`): sheet order, and per sheet its typed inputs (`cells`, keyed `"row:col"`), `styles`, `notes`, column/row sizes, merges, freeze, charts, rules, validation and filter. Inputs and formatting are separate maps, so two people typing and formatting the same cell both keep their change. Structural changes (insert/delete, rename, delete sheet) rewrite formulas on every sheet.
- `lib/sheets/engine.js`: the calculator, on fast-formula-parser with formulajs filling its gaps and Kowari's own `XLOOKUP`, `XMATCH`, the `*IFS` family, the dynamic-array functions, `OFFSET`/`INDIRECT`, array broadcasting for operators and Excel's error propagation. It tracks which cells each formula reads, so an edit recalculates only what depends on it; long chains are computed without overflowing the stack and circular references give `#CIRC!`.
- `lib/sheets/refs.js` (moving and rewriting references), `values.js` (typed entries and number formats, via SSF), `address.js`, `fill.js`, `rules.js`, `clipboard.js`, `functions-help.js`, `templates.js`.
- `editor/sheet-grid.js`: the grid drawn on a canvas, so a sheet with 100,000 rows scrolls smoothly; `editor/sheet.js` the editor; `editor/sheet-charts.js` charts (Chart.js, loaded on first use); `editor/sheet-io.js` Excel/CSV (ExcelJS, loaded on first use; SheetJS only for `.xls`); `editor/sheet-xlsx-charts.js` writes charts into `.xlsx` files and reads them back (fflate). Built with `npm run build` in `editor/`.
- `collab/sheets.js`: spreadsheet edits for agents inside the collaboration Durable Object. Agents' reads are calculated on the server with the same engine.
- `lib/sheets/server.js`: the engine bundled with its npm packages for Pages Functions (agents, Status). The Pages project has no build step, so Functions can't load packages from `node_modules`: after changing the engine, run `npm run build:sheets` and commit the result (a test fails if it's out of date).
- Limits: 100,000 rows × 702 columns (ZZ) per sheet; agents write up to 20,000 cells per call; imports up to 500,000 cells.

Tests: `tests/sheets.test.js` (addresses, reference rewriting, typed entries and formats, the engine, spilling, recalculation, the shared model with two editors, templates, and the agent tools end to end).
