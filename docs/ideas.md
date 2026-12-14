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
```

## The tracks

Every idea belongs to one track, and the student chooses which they want (any or all):

| Track | What it is |
| --- | --- |
| **Applied** | Build a working system for real users, judged by how well it works. |
| **Entrepreneurship** | A venture: a validated customer problem, value proposition, business model and evidence of demand. |
| **Thesis** | Answer a research question and produce new knowledge. Software only supports the study. |

The ten ideas are split across the chosen tracks (for example 5 + 5, or 4 + 3 + 3), and each writer gets track-specific guidance and output fields (users/features/evaluation; customer/business model/validation; research questions/hypotheses/method/contribution).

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

Workers AI latency varies between calls, so every stage is **hedged** (`hedge()`): if the main model hasn't answered in time, the same request starts on Gemma 4 and the first valid answer wins. Paper searches give up on any one slow source after 8 s, papers are read 6 at a time, and the gap hunter has a 35-second budget (told to record its gaps at 18 s).

A typical search takes about 2–3 minutes and is streamed to the page step by step (Server-Sent Events from `POST /api/ideas/:id/research`). Every model call is recorded in `ai_usage` with its token counts and cost. Measured during development, a full search costs about $0.05–0.08. Most of that is the idea writers, each of which reads ~7k tokens of evidence. A coach turn costs about $0.0003. Rate limits: 150 coach messages an hour, 8 searches and 20 new chats a day per person.

| Model (Workers AI, open weights) | $ / M tokens in / out | Used for |
| --- | --- | --- |
| `@cf/zai-org/glm-4.7-flash` | 0.06 / 0.40 | coach, planner, screener, gap hunter, presenter, Chapter 1 draft |
| `@cf/openai/gpt-oss-120b` | 0.35 / 0.75 | idea writers, gap extraction fallback |
| `@cf/google/gemma-4-26b-a4b-it` | 0.10 / 0.30 | hedge and fallback for everything |

## Data

Migration `0013_ideas.sql`:

| Table | Holds |
| --- | --- |
| `idea_chats` | Mode, tracks, status (`interview` → `researching` → `ideas` → `committed`), the brief, coverage, and the research corpus (papers, datasets, gaps, stats). |
| `idea_messages` | The conversation; research results are a `research` message with stats, gaps and the agent's log. |
| `ideas` | Each idea in full (JSON), its batch (each search or "more ideas" is a new batch) and status (`new`, `liked`, `dismissed`, `chosen`). |
| `ai_usage` | Tokens and cost per call. |

It also adds `projects.track`, `projects.idea`, `collections.project_id` (so teammates see a project's papers) and `documents.seed` (content a template fills in on first open).

## API

| Method and path | Does |
| --- | --- |
| `GET /api/ideas` | Your chats, your profile, and how many ideas you've saved. |
| `POST /api/ideas` | Start a chat `{ mode: "find" \| "have", tracks }`; the coach writes the first message. |
| `GET /api/ideas/:id` | The chat, its messages and ideas. |
| `PATCH /api/ideas/:id` | Rename it or change its tracks. |
| `DELETE /api/ideas/:id` | Delete the chat (projects made from it stay). |
| `POST /api/ideas/:id/message` | `{ text }`: one coach turn. |
| `POST /api/ideas/:id/research` | `{ kind: "search" \| "more", feedback }`: runs the agent and streams progress. |
| `PATCH /api/ideas/:id/ideas/:ideaId` | `{ status: "liked" \| "dismissed" \| "new" }` |
| `POST /api/ideas/:id/commit` | `{ ideaId }`: make it a project. |
| `GET /api/projects/:id/overview` | Everything in a project, for its workspace page (`/project?id=`). |

## Tests

`npm test` runs the suite (Node's built-in test runner, no dependencies). The database tests apply the real migrations to Node's built-in SQLite through a small D1-compatible adapter (`tests/helpers/d1.js`). The agent tests run the whole pipeline with a scripted fake model and tools (`tests/helpers/fake-ai.js`), covering:

- section extraction from HTML, JATS and plain text
- JSON recovery
- brief merging and readiness
- ranking, grounding, duplicate detection and label humanising
- hedging, the gap hunter's budget and refusal of duplicate gaps
- every fallback path
- the commit step against the real schema
- the seeded templates
