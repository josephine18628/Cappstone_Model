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
