# Ideas: the Idea Coach and research agent

Ideas turns a student's interests into ten evidence-backed project ideas, then turns the one they choose into a ready-to-work project. It has three parts: a coaching conversation, a research agent that reads the literature, and a commit step that sets up the project.

```
 Student ──chat──► Coach (GLM-4.7 Flash)                 lib/ideas/coach.js, prompts.js
                     │  builds the "brief" turn by turn
                     ▼  (ready when the essentials are known)
              Research agent                              lib/ideas/agent.js
   1 plan      9 search angles + 4 dataset queries        GLM-4.7 Flash, JSON
   2 search    OpenAlex, Semantic Scholar, arXiv,         lib/ideas/tools.js → lib/papers
               Crossref, Europe PMC, CORE (parallel)
   3 screen    rank (code) + choose 14 to read (model)    rankPapers + GLM
   4 read      conclusion, future work, limitations       lib/papers/extract.js
               (HTML, JATS, CORE text, PDF via toMarkdown,  + Gemma 4 vision OCR for scans)
   5 gaps      tool-using agent: novelty-check searches,  GLM with tools: search_papers,
               record gaps (near-duplicates refused)      read_paper, search_datasets, record_gap
   6 ideas     one writer per idea, all in parallel,      gpt-oss-120b, hedged by Gemma 4
               each on its own gap; spares + top-ups
   7 present   short message naming the best fits         GLM-4.7 Flash
                     │
                     ▼
 Student picks ──► Commit                                 lib/ideas/commit.js
   project + proposal (Ashesi or general template, title, name, drafted Chapter 1, references)
   + evidence collection (papers and datasets) + 8 milestones across their timeline
   (+ an "Ethics (IRB) approval" milestone and a filled-in Ethics section when people are involved)
```

## The tracks

A capstone is exactly one kind of project, so each idea chat has exactly **one** track. The student picks it on the start screen (Start stays disabled until they do) and can switch it from the chat header; the next search then writes ideas for the new track. The API rejects a chat without a track and keeps only the first if an older client sends a list.

| Track | What it is |
| --- | --- |
| **Applied** | Build a working system for real users, judged by how well it works. |
| **Entrepreneurship** | A venture: a validated customer problem, value proposition, business model and evidence of demand. |
| **Thesis** | Answer a research question and produce new knowledge. Software only supports the study. |

All ten ideas are in that track, and each writer gets track-specific guidance and output fields (users/features/evaluation; customer/business model/validation; research questions/hypotheses/method/contribution). The coach shapes its questions for the track too.

## Voice

Students can speak instead of typing. The mic button in the composer records with `MediaRecorder` (WebM/Opus, or MP4 on Safari), shows a live level meter and timer (up to 3 minutes; Escape cancels), then posts the audio to `POST /api/voice/transcribe`. That runs **Whisper large-v3 turbo** (`@cf/openai/whisper-large-v3-turbo`, $0.0005 per audio minute) with voice-activity filtering, and the text goes into the message box (after anything already typed) so the student can check and edit it before pressing Send. Nothing is sent automatically.

Whisper mishears local names, so each request carries a hint built from the student's profile: a natural sentence naming their school, country, programme, interests, and that country's places and languages (`speechHint()`). A sentence works; a keyword list doesn't. In testing, "Twi" came back as "Chui" with a keyword list and correctly with the sentence. Limits: 8 MB per recording and 120 recordings an hour per person.

## Watching the agent work

While it researches, the progress card shows what the agent is doing at this moment, greyed with a moving shimmer: *Searching "Twi speech recognition children"*, *Reading "Low-resource speech recognition using pre-trained…"*, *Checking whether "code-switching ASR Twi English" is already solved*, *Writing an idea from: No ASR system has been evaluated on…*. These are `activity` events on the stream, next to the `step` and `log` events.

The finished research card summarises the run ("Searched 15 angles, found 56 papers, read 10 closely and recorded 11 gaps") and has three drop-downs:
- **Papers kept**: every paper in the corpus, linked to the paper page. The papers behind the most ideas come first, then the ones read closely, each marked with what was read (abstract, PDF, OCR, CORE full text).
- **Gaps found**
- **What the agent did**

"Found" counts every distinct paper any search returned, including the gap hunter's novelty checks.

## Reading full text, including scanned PDFs

Abstracts rarely say what's left to do, so the reader goes after the conclusion, future work and limitations (`readFullText()` in `lib/papers/extract.js`). It tries, in order:
1. HTML from arXiv, PubMed Central or the publisher
2. JATS XML
3. CORE's extracted text
4. The open-access PDF

PDFs are handled in two ways:
- **Text PDFs** go through Workers AI's document conversion (`env.AI.toMarkdown`). PDF text often runs headings into paragraphs ("5 Conclusion and Future WorkWe…"), so `sectionsFromFlatText()` splits on numbered and unnumbered headings and stops at References.
- **Scanned PDFs** come back from conversion with no text. Their page images (embedded JPEGs, found by `extractJpegs()`) are transcribed by Gemma 4's vision model, up to 4 pages at about 1.7 s a page. This is the server-side counterpart of the reader's in-browser OCR.

Each reading is accepted only if it actually yields a conclusion, future work or limitations. Otherwise the next source is tried, and in the end the abstract is used. Papers have 18 seconds to be read, 8 at a time.

## Ethics and IRB

Projects that involve people need approval from the school's ethics board (Institutional Review Board) before any data is collected. Every idea carries an assessment `ethics: { review: "none" | "minimal" | "irb", why, considerations[] }`:
- The writers assess each idea. Anything with participants (interviews, surveys, user tests, classroom or field trials), recordings, personal data, children or health data is `irb`. The considerations say what the board will look at: consent (for minors, parental consent and the child's own assent), anonymisation, storage and deletion, risks, and permission from the school or community.
- `assessEthics()` is a deterministic safety net. If the text mentions people in those ways and the writer said otherwise, the idea is upgraded to `irb` with standard considerations.
- `unethicalCore()` drops ideas whose core is inferring sensitive traits about individuals (gender, ethnicity, religion and so on) or covert monitoring. Auditing a system *for* such bias is kept.

The student sees an "IRB review" badge on the card and an Ethics section in the details. The coach tells them approval takes weeks and must come first. When an IRB idea becomes a project:
- an **Ethics (IRB) approval** milestone is placed before the proposal and data collection
- the proposal's **Ethics** section is filled in with the assessment and considerations
- the confirmation message explains both

## The coach

`coachSystem()` in `lib/ideas/prompts.js` is the most important prompt. It:

- Starts by confirming the onboarding profile (interests, school, programme) rather than asking from scratch.
- Asks one specific, thought-provoking question per turn. It reflects first, uses stories, contrasts, stakes and constraints, and generic questions ("What are your interests?") are explicitly banned.
- Keeps a structured **brief**: interests, motivation, problems seen, setting, users, tracks, skills, constraints (months, team, budget, data, compute), goals, things to avoid, and the student's own idea if they have one. It records the latest message first, including explicit negatives ("no budget"). `mergeBrief()` unions lists so nothing the student said is lost.
- Scores **coverage** 0–2 on eight dimensions. `readiness()` decides when there's enough to search, and the student can always press "Find ideas now".
- After research, switches to a **choosing** phase. There it discusses only the real ideas and their evidence, asks decision-forcing questions, and can offer "Make this my project", "More ideas like these" or "Search a new direction".

## Grounding and quality

- Papers, datasets and gaps carry short labels inside the agent (`P4`, `D10`, `G2`). `validateIdeas()` drops any citation that isn't a real label, and any idea left with no evidence. `humanise()` turns the labels into readable references ("Kim et al. (2023)", the dataset's title) before the student sees anything.
- The gap hunter must run a novelty-check search on promising gaps before recording them, and near-duplicate gaps are refused with a request for a genuinely different one.
- Duplicate ideas are detected on **distinctive** words. Words most candidates share (the student's own context, such as "offline", "reading", "Ghana") are ignored, so different ideas in the same setting are kept.
- Each writer builds on its own gap and sees the others only as background. A few spare writers run in the same round, so dropped ideas rarely need a second, slower round. A final round on the fast model guarantees the full set.

## Speed and cost

Workers AI latency varies between calls, so every stage is **hedged** (`hedge()`): if the main model hasn't answered in time, the same request starts on Gemma 4 and the first valid answer wins. Paper searches give up on any one slow source after 8 s, papers are read 8 at a time (18 s each, so a PDF can be converted or OCR'd), and the gap hunter has a 35-second budget (told to record its gaps at 18 s).

A typical search takes about 2–3 minutes and is streamed to the page step by step (Server-Sent Events from `POST /api/ideas/:id/research`). Every model call is recorded in `ai_usage` with its token counts and cost. Measured during development, a full search costs about $0.05–0.08. Most of that is the idea writers, each of which reads ~7k tokens of evidence. A coach turn costs about $0.0003. Rate limits: 150 coach messages an hour, 8 searches and 20 new chats a day per person.

| Model (Workers AI, open weights) | $ / M tokens in / out | Used for |
| --- | --- | --- |
| `@cf/zai-org/glm-4.7-flash` | 0.06 / 0.40 | coach, planner, screener, gap hunter, presenter, Chapter 1 draft |
| `@cf/openai/gpt-oss-120b` | 0.35 / 0.75 | idea writers, gap extraction fallback |
| `@cf/google/gemma-4-26b-a4b-it` | 0.10 / 0.30 | hedge and fallback for everything, OCR of scanned PDF pages |
| `@cf/openai/whisper-large-v3-turbo` | $0.0005 / audio minute | voice input |

## Data

Migration `0013_ideas.sql`:

| Table | Holds |
| --- | --- |
| `idea_chats` | Mode, tracks, status (`interview` → `researching` → `ideas` → `committed`), the brief, coverage, and the research corpus (papers, datasets, gaps, stats). |
| `idea_messages` | The conversation; research results are a `research` message with stats, gaps, the papers kept and the agent's log. |
| `ideas` | Each idea in full (JSON), its batch (each search or "more ideas" is a new batch) and status (`new`, `liked`, `dismissed`, `chosen`). |
| `ai_usage` | Tokens and cost per call. |

It also adds `projects.track`, `projects.idea`, `collections.project_id` (so teammates see a project's papers) and `documents.seed` (content a template fills in on first open).

## API

| Method and path | Does |
| --- | --- |
| `GET /api/ideas` | Your chats, your profile, and how many ideas you've saved. |
| `POST /api/ideas` | Start a chat `{ mode: "find" \| "have", track: "applied" \| "entrepreneurship" \| "thesis" }`; the coach writes the first message. |
| `GET /api/ideas/:id` | The chat, its messages and ideas. |
| `PATCH /api/ideas/:id` | `{ title }` to rename it, `{ track }` to switch track. |
| `DELETE /api/ideas/:id` | Delete the chat (projects made from it stay). |
| `POST /api/ideas/:id/message` | `{ text }`: one coach turn. |
| `POST /api/ideas/:id/research` | `{ kind: "search" \| "more", feedback }`: runs the agent and streams progress. |
| `PATCH /api/ideas/:id/ideas/:ideaId` | `{ status: "liked" \| "dismissed" \| "new" }` |
| `POST /api/ideas/:id/commit` | `{ ideaId }`: make it a project. |
| `POST /api/voice/transcribe?chat=` | Raw audio body (`audio/webm`, `audio/mp4`, …): returns `{ text, seconds }`. |
| `GET /api/projects/:id/overview` | Everything in a project, for its workspace page (`/project?id=`). |

## Tests

`npm test` runs the suite (Node's built-in test runner, no dependencies). The database tests apply the real migrations to Node's built-in SQLite through a small D1-compatible adapter (`tests/helpers/d1.js`). The agent tests run the whole pipeline with a scripted fake model and tools (`tests/helpers/fake-ai.js`), covering:

- section extraction from HTML, JATS, plain text and flat PDF text; finding page images in a scanned PDF (a real fixture); reading text and scanned PDFs
- one track per chat; live activity events; paper counts and the Papers list order
- ethics assessment, the IRB safety net, dropping sensitive-inference ideas, the IRB milestone and Ethics section
- voice transcription (request shape, usage cost) and the speech hint
- JSON recovery
- brief merging and readiness
- ranking, grounding, duplicate detection and label humanising
- hedging, the gap hunter's budget and refusal of duplicate gaps
- every fallback path
- the commit step against the real schema
- the seeded templates

## Projects built before (GitHub)

The research checks what people have already built, not just what's been published (`lib/github.js`):

- The planner writes 3 GitHub queries (the words developers use in repository names, e.g. "Twi speech
  recognition") alongside its paper and dataset queries. The repositories found join the evidence as R1, R2….
- The gap agent has a `search_github` tool: for gaps about an app, tool, model or system it checks whether a
  project already does it, and drops the gap or sharpens it to what that project lacks.
- The idea writer sees the projects, must change an idea that an existing project already covers, and lists the
  relevant ones in `prior_work` (`builds_on`, `similar` or `reuse`, with how) plus a `github_query`.
- With the `GITHUB_TOKEN` secret set, each finished idea gets one more GitHub search with its `github_query`; close
  projects the research didn't surface are added as "similar". Without the token this step is skipped (GitHub
  allows 10 anonymous searches a minute, shared across Cloudflare's addresses).
- The idea's details show them under **Built before on GitHub**.

GitHub's search matches loosely ("twi" finds Twilio), so results are filtered: every query word must be a whole
word (short words) or start a word (longer ones) in the repository's name, description or topics. Forks and
archived repositories are left out; a query with no results is retried with its first three, then two, words.

The token is a fine-grained personal access token with no permissions (it can only read public data), stored as
a Pages secret: `npx wrangler pages secret put GITHUB_TOKEN --project-name kowari`. It gives 30 searches a minute.
