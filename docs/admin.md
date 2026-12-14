# Admin dashboard

`/admin` shows everything happening across Kowari. It's for the people whose account email is listed in `ADMIN_EMAILS` (a comma-separated variable in `wrangler.toml`, and in `.dev.vars` locally); matching ignores case. Everyone else is redirected from the page to their dashboard, the admin APIs answer 404 so the area isn't advertised, and the sidebar shows an **Admin** link only to admins (`/api/auth/me` returns `isAdmin`).

A date-range control (7 days, 30 days, 90 days, 1 year) scopes every number and chart. Changes are compared with the previous period of the same length.

| Tab | Shows |
| --- | --- |
| **Overview** | People (new, onboarded), active people, research runs, ideas, AI cost; projects, saved ideas, documents, files and diagrams. Daily trends for sign-ups, active people, research runs and AI cost; AI cost by feature; who's using Kowari, by role. |
| **Users** | Everyone, searchable by name, email or school and sortable by newest, last active, AI cost or name. Click a person to see their profile, logins, AI cost per day and by feature, idea chats (track, status, runs, ideas, cost), projects and documents. |
| **AI usage** | Cost, calls, tokens and the average cost of a research run; cost per day; cost by model; tables by feature and model; the people with the highest AI cost. |
| **Research runs** | The latest runs: who, which chat, papers found and read, gaps, ideas, how long it took, and the chat's total cost. |
| **Schools** | Schools with the most people, and schools people added during onboarding, which can be renamed or removed. Dataset schools can't be changed. Removing a school leaves its people without one. |

## Where the numbers come from

- **AI cost**: `ai_usage`, one row per model call with tokens and cost (Whisper is priced per audio minute). The research pipeline's steps (`plan`, `screen`, `agent`, `gaps`, the writers `ideas:*`, `present`) roll up into one feature, "Idea research"; OCR and voice are their own features.
- **Active**: `users.last_seen_at`, which the middleware updates at most every 10 minutes per person, off the request path (`waitUntil`). The daily series counts anyone who signed in or used AI that day.
- **Research runs**: `research` messages in `idea_messages`, with the stats the agent saved.

Migration `0014_admin.sql` adds `users.last_seen_at` and indexes for the date-range queries.

## API

| Method and path | Does |
| --- | --- |
| `GET /api/admin/overview?days=` | KPIs, daily series, AI by feature, model and person, recent runs, schools. |
| `GET /api/admin/users?q=&sort=&page=&days=` | 50 people per page with counts and AI cost. |
| `GET /api/admin/users/:id` | One person in full. |
| `PATCH /api/admin/schools/:id` | `{ name, country }`: fix a school people added. |
| `DELETE /api/admin/schools/:id` | Remove a school people added. |

Charts are plain SVG drawn in `src/app/admin.js`. Each chart has a hover tooltip and a "Show as a table" view. Tests: `tests/admin.test.js`.

## Feedback forms

The **Forms** tab lists every form with its status, who it's for, reach, responses and response rate. **New form** opens the builder (`/form-builder?id=`, admins only), which works like Tally:

- The form is a page: click the title, description or any question to edit it in place.
- Type `/` on the last line (or click `+` beside any block) to insert a block. Text typed before the `/` becomes the question.
  - Questions: short answer, long answer, multiple choice, checkboxes, dropdown, rating, linear scale, email, number, date.
  - Layout: heading, text, divider, page break.
- In option lists, Enter adds an option, Backspace on an empty one removes it, and "Other" lets people type their own.
- Drag a block by its handle to reorder it. Clicking the handle offers required/optional, duplicate, move, delete and "turn into" another question type. The `*` beside a question toggles whether it's required.
- Everything autosaves. **Preview** shows exactly what people see, using the same renderer as `/form`.
- **Publish** chooses the audience: everyone, or people at specific schools (with a live count). You can narrow it to roles, and optionally email everyone it's for. People who join later and match see it too. A live form can be shared by link, or closed.
- **Results** shows each question's summary (choice counts, rating and scale averages with distributions, text answers) and every response with the person and their school, and downloads them as CSV. The CSV is protected against spreadsheet formula injection.

People see a live form on their dashboard until they answer it or choose "Not now". They answer at `/form?id=`: one page at a time if the form has page breaks, with required questions checked in the browser and on the server, and one response each.

| Method and path | Does |
| --- | --- |
| `GET/POST /api/admin/forms` | List forms; create one |
| `GET/PATCH/DELETE /api/admin/forms/:id` | One form; autosave; delete |
| `POST /api/admin/forms/:id/publish` | `{ status: live \| closed \| draft, audience, email }` |
| `GET /api/admin/forms/:id/responses[?format=csv]` | Summary and responses |
| `GET /api/admin/forms/audience` | Schools with people, and the reach of a choice |
| `GET /api/forms` | Forms waiting for me |
| `GET/POST /api/forms/:id` | A form to answer; submit answers |
| `POST /api/forms/:id/dismiss` | Not now |

## Agents

The **Agents** tab shows agent activity: actions per day, most-used tools, who uses agents, connected apps and tokens, and the latest actions. See [agents.md](agents.md).

Migration `0015_forms_and_agents.sql` adds `forms`, `form_responses`, `form_dismissals`, `api_tokens`, `oauth_clients`, `oauth_codes` and `agent_calls`. Tests: `tests/forms.test.js`.

## Status

**Admin → Status** checks, live, everything Kowari depends on, from where Kowari runs (`lib/status.js`,
`GET /api/admin/status`). Each check makes a real, harmless request, so "Working" means it actually works:

| Group | Checks |
|---|---|
| Platform | D1 (counts people and documents), R2 (lists one file), live editing (opens a status room in the collab worker), email (the mailer's `/health`: is its email binding there; sends nothing), Turnstile (sends a deliberately invalid token: Cloudflare's answer says whether the secret key is valid) |
| AI | The fast, deep and fallback Workers AI models each answer "Reply with the single word OK" (recorded as `status` usage against the admin) |
| GitHub | The token (`/rate_limit`: accepted or rejected, searches left of 30 a minute) and a real repository search |
| Research papers | One tiny search per source (arXiv, OpenAlex, Crossref, Europe PMC, Hugging Face, Semantic Scholar, CORE) and an Unpaywall DOI lookup |
| Datasets | One tiny search per source, IMF yearly figures for Ghana, and a Ghana chart table served from `/data/ghana/` |
| Writing tools | The LaTeX compiler builds a one-line PDF, Kroki renders a test diagram, DiceBear draws a picture |

States: **Working**, **Limited** (works but rate limited or missing an optional key; the detail says which key
would help), **Not working**, **Not set up** (optional, e.g. CORE without `CORE_API`). Every row has its own
"check again" button; a check that doesn't answer within 22 seconds counts as not working.
