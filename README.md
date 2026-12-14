# Kowari

Kowari is a workspace for capstone and final-year projects. Students find papers and datasets, plan the project with their team, write the proposal and report together, and export it ready to submit.

Live at **https://kowari.visiostudioworks.com**. It runs entirely on Cloudflare: Pages, Pages Functions, D1, R2, Durable Objects and Email Sending.

## Features

| Area | What it does |
| --- | --- |
| **Accounts** | Email and password sign-up and login, with Turnstile bot checks and rate limiting. Settings for name, email (confirmed by link) and password, plus DiceBear profile pictures. |
| **Onboarding** | Asked once after sign-up: role, school, programme, level, graduation year, interests, capstone stage and goals. Students choose from 10,000+ universities or add a missing one, which then appears for everyone. |
| **Research** | Paper search across arXiv, Crossref, OpenAlex, Europe PMC, Semantic Scholar, Hugging Face, CORE and Unpaywall. Abstracts, conclusions and "next steps" are pulled out of HTML, JATS, PDF, OCR and CORE text, and papers open in a reader with a section rail. |
| **Ideas** | The Idea Coach interviews the student (confirming their onboarding profile, then sharp, specific questions), and a research agent built on Workers AI does the rest: it searches six scholarly sources, reads conclusions and future work, finds gaps and checks they're still open. It reads full text where it can, including converted and OCR'd PDFs. Students can type or speak (Whisper speech-to-text), and they watch it work live, paper by paper. It also checks GitHub for projects people have already built, so each idea says what exists and what it adds. It brings back 10 ideas in the student's track (Applied, Entrepreneurship or Thesis), each citing the papers behind it and flagged when it needs ethics (IRB) approval. The student chooses one, and it becomes a project with a pre-filled proposal (Ashesi template for Ashesi students), an evidence collection and milestones, with IRB approval scheduled first when people are involved. See [docs/ideas.md](docs/ideas.md). |
| **Datasets** | Search World Bank Data360, the IMF (World Economic Outlook and IMF datasets), Ghana Open Data, Kaggle, Hugging Face, Zenodo, Dataverse, Figshare, DataCite and Data.gov, with previews and charts. IMF and World Bank indicators chart for the student's own country, and Ghana's open data is checked, cleaned and charted before anyone downloads a file. Ideas use these figures to ground their problems. See [docs/datasets.md](docs/datasets.md). |
| **Library** | Bookmarks and collections for papers and datasets. |
| **Team and projects** | Invite teammates by email (sent from kowari@visiostudioworks.com) and in the app. Each project is a full project-management workspace: an overview with charts (burn-up, task funnel, weekly throughput, workload, activity heatmap, deadlines), a drag-and-drop board, a list with bulk actions, a draggable Gantt timeline, a calendar, a side panel per task with checklist, comments and history, **team messaging** with @mentions, #task links, emoji, reactions and replies, and **notes** (typed notes, a live whiteboard and sticky-note boards). A project can have a **GitHub repository**: create or link it, then browse, edit and commit from the Code tab (see [docs/github.md](docs/github.md)). Students add their **supervisor**, who reviews documents with verdicts and their own tags. **⌘K** jumps anywhere. See [docs/projects.md](docs/projects.md). |
| **Documents** | A live collaborative editor in the layout of the Extend Word editor: Word-style toolbar, A4 pages, page thumbnails, zoom, night page, read-only mode and comments. Headings and captions are numbered automatically, and the table of contents and lists of figures and tables update themselves and link to their sections. Includes the **Ashesi applied-project template**, a history of who changed what and when, saved versions with restore, PDF export with roman and arabic page numbering, and Word (.docx) import and export. |
| **LaTeX** | A collaborative LaTeX editor (Overleaf-style) with live cursors, a file tree and outline, autocomplete for `\cite` and `\ref`, and a PDF that rebuilds as you type, with clickable errors. Templates: **Ashesi report in LaTeX**, **IEEE conference paper** (IEEEtran) and a blank article. See [docs/latex.md](docs/latex.md). |
| **Spreadsheets** | An Excel-style spreadsheet everyone on a project edits live: 460+ Excel functions (XLOOKUP, SUMIFS, FILTER, SORT, UNIQUE and other dynamic arrays that spill), number formats (cedis, percent, dates day-first), formatting, borders, merges, frozen panes, sort and filter, conditional formatting, dropdown lists, notes, find and replace, fill handle series, and live charts (column, bar, line, area, pie, doughnut, scatter). Imports and exports Excel (.xlsx) and CSV, keeps a version history, and agents can read the calculated values and write cells, formulas and charts. Templates: budget, survey results, experiment log and project plan. See [docs/sheets.md](docs/sheets.md). |
| **Files** | Upload PDF and Word files (stored privately in R2). PDFs open in the Extend PDF editor, where annotations, comments and signatures are shared live and saved into the PDF. Word files open in the Extend Word editor, with one editor at a time and others following along, or can be turned into a live Kowari document with "Co-edit live". |
| **Dark mode** | Light, dark or follow the device, from the top bar, the user menu or Settings → Appearance. Built on Loopo's dark tokens with Kowari's purple; documents and PDFs stay on white paper. |
| **Admin** | `/admin`, for people listed in `ADMIN_EMAILS`. Shows people, activity, research runs, content counts and AI cost over 7, 30 or 90 days or a year. Includes daily trends; AI cost by feature, model and person; a searchable user list with a full profile and usage for each person; recent research runs; and moderation of schools people added. Admins also build **feedback forms** in a Tally-style editor, send them to everyone or to particular schools and roles, and read the results (with CSV export). **Roles** sets what each role can use, gives individual people more or less access, and switches features on or off for everyone (feature gating, enforced on the server and for agents). **Status** checks every outside service Kowari depends on, live (AI models, GitHub token, paper and dataset sources, LaTeX compiler, email, storage). See [docs/admin.md](docs/admin.md) and [docs/roles.md](docs/roles.md). |
| **Agents (MCP)** | Kowari is an MCP server at `/mcp`. People connect Claude, ChatGPT, Claude Code, Cursor and other agents (the **Agents** page walks them through each app step by step and confirms when it connects). Agents can create documents from templates, write into them by section in Markdown (live, with history), add images and diagrams, search and save papers and datasets, and manage projects and milestones. Idea generation is not available to agents. See [docs/agents.md](docs/agents.md). |
| **Resources: Diagrams** | Flowcharts, use case, sequence, architecture, C4, ER, schema, class, state, timeline, data flow, mind map and chart templates. Written as text in Mermaid, PlantUML, D2, Graphviz, DBML and more, and drawn live by Kroki. Diagrams can be shared with a project, downloaded as SVG or PNG, and added to documents as numbered figures. |

## How it fits together

```
Browser ──► Cloudflare Pages (src/)            static pages, styles and front-end code
              │
              ├─ Pages Functions (functions/)  API and auth middleware
              │     ├─ D1 "kowari-auth" (DB)   users, sessions, projects, documents, files, diagrams…
              │     ├─ R2 "kowari-files" (FILES)        uploaded PDF and Word files
              │     ├─ Service binding (MAILER) ─► Worker "kowari-mailer" (mailer/)  sends email
              │     └─ Durable Object (DOCS)    ─► Worker "kowari-collab" (collab/)  live editing
              │
              └─ External APIs                 paper and dataset sources, Kroki, DiceBear
```

- **Auth:** passwords are hashed with PBKDF2-SHA256 (100k iterations). Sessions are stored as SHA-256 hashes behind a `__Host-` cookie. `functions/_middleware.js` protects app pages and private APIs, blocks cross-site writes, and sends new accounts to onboarding.
- **Live editing:** each document or file has its own Durable Object (`DocumentRoom`), built on Yjs and PartyServer. The Pages Function checks access, then forwards the WebSocket with the user's identity in trusted headers. That lets the room attribute every change to a person and keep sessions and versions in its own SQLite storage.
- **Email:** Pages can't send email directly, so a private Worker with a `send_email` binding does it. It has no public URL.

## Project layout

| Path | Contents |
| --- | --- |
| `src/` | The site Cloudflare Pages serves: HTML pages, `app/` (styles and page scripts), `assets/`, `_routes.json` (which paths run Functions) and `_headers`. |
| `functions/` | Pages Functions: `_middleware.js` and `api/*` (auth, papers, datasets, library, team, projects, milestones, documents, files, schools, onboarding, diagrams, account). |
| `lib/` | Shared server code: auth, rate limits, Turnstile, team access, documents, files, diagrams, profile, Workers AI (`ai.js`), the idea agent (`ideas/`), and the paper and dataset source adapters. |
| `tests/` | `npm test`: unit and integration tests (Node's test runner; real migrations on Node's SQLite; scripted fake models). |
| `docs/` | Design notes, starting with [the idea agent](docs/ideas.md). |
| `migrations/` | D1 schema migrations (`0001`–`0017`). `0011` seeds the schools list. |
| `editor/` | Source of the document editor (Tiptap, Yjs, Word import and export). It builds to `src/app/editor/`. |
| `viewer/` | React app for uploaded files (Extend PDF and Word editors, shadcn/ui). It builds to `src/app/viewer/`. |
| `collab/` | The `kowari-collab` Worker that hosts the `DocumentRoom` Durable Object. |
| `mailer/` | The `kowari-mailer` Worker for transactional email. |

Built output (`src/app/editor/`, `src/app/viewer/`) is committed, because Pages serves `src/` as is with no build step.

## Local development

You need Node.js 20+ and Wrangler 4.

```sh
# 1. Local secrets (never committed)
cat > .dev.vars <<'EOF'
TURNSTILE_SECRET=1x0000000000000000000000000000000AA   # Cloudflare's always-passes test secret
TURNSTILE_HOSTNAMES=localhost
ADMIN_EMAILS=you@example.com                          # who can open /admin locally
EOF

# 2. Local database
npx wrangler d1 migrations apply kowari-auth --local

# 3. Run the collaboration Worker, then the site (two terminals)
cd collab && npm install && npx wrangler dev --port 8790 --inspector-port 9339
npx wrangler pages dev --port 8788
```

Open http://localhost:8788. Run the tests with `npm test`. Don't run `wrangler d1 execute` while `pages dev` is running; it can crash the local server.

Rebuild the front-end bundles after changing their source:

```sh
cd editor && npm install && npm run build   # → src/app/editor/
cd viewer && npm install && npm run build   # → src/app/viewer/
```

## Deployment

The Pages project `kowari` is connected to this repository: pushing to `main` deploys the site. The Workers and database changes are deployed separately:

```sh
npx wrangler d1 migrations apply kowari-auth --remote   # new migrations
cd collab && npx wrangler deploy                        # when collab/ changes
cd mailer && npx wrangler deploy                        # when mailer/ changes
```

**Before pushing front-end changes, run `npm run stamp`.** It gives every `/app/` asset link a new `?v=` tag. The custom domain's zone tells browsers to cache files for 4 hours, so without a new tag a fresh page can load yesterday's scripts and break. `src/_headers` asks for `no-cache` on `/app/*`, but the zone's Browser Cache TTL setting currently overrides it. Setting that to "Respect existing headers" would make the stamp optional.

## Configuration

Bindings are declared in `wrangler.toml`: `DB` (D1), `FILES` (R2), `DOCS` (Durable Object), `MAILER` (service), `AI` (Workers AI), and the `TURNSTILE_HOSTNAMES` and `ADMIN_EMAILS` variables. `ADMIN_EMAILS` is a comma-separated list of account emails that can open the admin dashboard. Locally, `wrangler pages dev` calls Workers AI remotely, so the Idea Coach works (and is billed) in development too. Secrets are set as Pages secrets in the Cloudflare dashboard (names only here):

| Secret | Used for |
| --- | --- |
| `TURNSTILE_SECRET` | Turnstile checks on sign-up and login |
| `CORE_API` | CORE full-text search |
| `OPENALEX_API` | OpenAlex (higher rate limits) |
| `SEMANTIC_SCHOLAR_API` | Semantic Scholar (higher rate limits) |
| `DATA_GOV_API` | Data.gov dataset search |
| `KAGGLE_USERNAME`, `KAGGLE_KEY` | Kaggle dataset search |

## Credits and licenses

- [Loopo design system](https://github.com/jubayer910/Loopo) (MIT) for the app UI.
- [Tiptap](https://tiptap.dev) (MIT), [Yjs](https://yjs.dev) (MIT) and [PartyServer / y-partyserver](https://github.com/cloudflare/partykit) (MIT) for the editor and live collaboration.
- [Extend UI](https://github.com/extend-hq/ui) (MIT) PDF and Word editors, built on [EmbedPDF](https://www.embedpdf.com) (MIT) and [@extend-ai/react-docx](https://www.npmjs.com/package/@extend-ai/react-docx) (MIT).
- [Paged.js](https://pagedjs.org) (MIT) for PDF export, [docx](https://docx.js.org) (MIT) for Word export and [mammoth](https://github.com/mwilliamson/mammoth.js) (BSD-2-Clause) for Word import.
- [Kroki](https://kroki.io) for diagram rendering.
- Open-weight models on [Workers AI](https://developers.cloudflare.com/workers-ai/) for the Idea Coach: GLM-4.7 Flash (Z.ai), gpt-oss-120b (OpenAI), Gemma 4 (Google, also used for OCR) and Whisper large-v3 turbo (OpenAI) for voice input.
- [University Domains and Names list](https://github.com/Hipo/university-domains-list) by Hipo (MIT) for the schools list.
- [Untitled UI file icons](https://www.untitledui.com/resources/file-icons) (solid style), used under the Untitled UI license.
- [Lucide](https://lucide.dev) (ISC) icons in the editor, [DiceBear](https://www.dicebear.com) avatars and [Open Peeps](https://www.openpeeps.com) illustrations.
