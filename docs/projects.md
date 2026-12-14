# Project management

Each project page (`/project?id=`) is a full workspace for the team. The owner and teammates assigned to the project can plan, update and discuss work. The page follows the Loopo design system: cards, pill meters, capsule bars, a funnel card, and side drawers.

## Views

| View | What it does |
| --- | --- |
| **Overview** | KPIs (open, overdue, due this week, done this week) and these cards: **progress over time** (a burn-up of planned vs done, with crosshair tooltip and table view), **task funnel** (planned → started → in review → done, with conversion at each stage), **completed per week** (capsule bars, last 12 weeks), **workload** (open tasks per person, overdue in red), **coming up** (tasks and milestones due in the next three weeks), an **activity heatmap** (updates per day, 12 weeks), **milestone progress**, and the **recent activity** feed. |
| **Board** | Kanban columns To do, In progress, In review and Done. Drag cards between and within columns (a line shows where they'll land) and add tasks at the bottom of any column. Cards show labels, priority, due date (red when overdue), checklist progress, comments and the assignee. |
| **List** | Tasks grouped by status (collapsible) and sortable by task, assignee, due date, priority or milestone. Tick a task off from its row or add one inline. Select tasks for **bulk actions**: mark done, move, assign or delete. |
| **Timeline** | A Gantt chart grouped by milestone. Milestones are phases with a diamond on their due date, and tasks are bars coloured by status. **Drag a bar** to move it, or drag its edges to change the start or due date. Click a row with no dates to schedule it. Zoom by day, week or month. Today is marked, and keyboard users move bars with the arrow keys. |
| **Calendar** | A month grid with tasks and milestones on their due dates. **Drag a task to another day** to reschedule it, keeping its length; click a day to add a task due then. Undated tasks are listed below and can be dragged onto a day. |
| **Messages** | The team's conversation. Type `@` to mention someone on the project, `#` to link a task (it shows as a chip that opens the task), and `:` for emoji (`:tada` → 🎉). Messages support replies, emoji reactions (quick reactions plus a searchable picker), editing (↑ edits your last message), deleting (by the author or the project owner) and links. Emoji-only messages show large. Mentions of you are highlighted. New messages arrive within a few seconds while the tab is open. Elsewhere, the tab shows an unread count, or a red **@n** when someone mentioned you, and the dashboard lists unread mentions. Agents can read and post (labelled "via Claude"). |
| **Docs & research** | The project's idea, documents, papers and datasets, diagrams and files. |

Filters (search, assignee, priority, label, My tasks) apply to every task view. Press `/` to jump to the filter, as in Loopo's tools bar. The board can also be sorted by due date, priority or recent updates; while sorted, dropping a card only changes its column.

Several pieces follow specific Loopo components:
- the **task funnel** follows the email funnel card: stacked rounded trapezoids, each narrowing into the next, with the conversion from the previous stage
- **Work by status** follows the revenue-by-channel card: a segmented bar and a row per status
- **Finished on time** follows the outcome component: on-time vs late as a split bar with a hatched remainder
- dates use the **reschedule popover** (due date: quick picks and a month calendar) and the **date-range popover** (start → due: presets and two months)
- **⌘K / Ctrl+K** opens the command palette anywhere in Kowari: actions, pages, projects, your tasks, documents and diagrams Each view has its own address (`#board`, `#list` …), and `&task=<id>` opens a task directly.

## The task panel

Clicking a task opens a side drawer, like Loopo's. It has:
- three mini stat cards: status, due date and checklist progress
- **Details**: status, assignee, priority, milestone, start and due dates, and labels, each editable in place
- a description and a checklist
- the task's **activity** (who created, moved, assigned, rescheduled or completed it) merged with its **comments**, and a comment box (⌘/Ctrl+Enter posts)

Changes show at once and save in the background, and are rolled back with a message if the server refuses. The dashboard has a **My tasks** card with your open tasks across all projects.

## Data and API

Migration `0017_messages.sql` adds `project_messages` (bodies keep `@[Name](email)` and `#[Title](taskId)` tokens; tokens for anyone or anything not on the project are turned back into plain text), `message_reactions` and `project_reads` (for unread counts). Endpoints: `GET/POST /api/projects/:id/messages` (`?since=` for live updates, `?before=` for older, `?count=1` for unread), `POST /api/projects/:id/messages/read`, `PATCH/DELETE /api/messages/:id`, `POST /api/messages/:id/reactions` and `GET /api/messages/mentions`.

Migration `0016_tasks.sql` adds:
- `tasks`: status, priority, assignee, start and due dates, milestone, labels, checklist and position (a float, so reordering touches one row)
- `task_comments`
- `project_activity`
- `milestones.start_date`, so milestones show as phases

| Method and path | Does |
| --- | --- |
| `GET/POST /api/projects/:id/tasks` | Tasks with people, milestones and labels; add a task |
| `GET/PATCH/DELETE /api/tasks/:id` | A task with comments and history; change it; delete it (owner or creator) |
| `POST /api/tasks/:id/comments` | Comment |
| `GET /api/projects/:id/insights` | The overview's numbers (`projectInsights()` in `lib/tasks.js`) |
| `GET /api/tasks/mine` | My open tasks across projects |

Agents get the same through MCP: `list_tasks`, `my_tasks`, `create_task`, `update_task`, `comment_on_task`, `get_task` and `project_progress`. Their changes are attributed as "Name (via Claude)" in the task history. Tests: `tests/tasks.test.js` and `tests/mcp.test.js`.

## Notes

The **Notes** tab holds the project's notes, shared live with everyone on the project (teammates and the
supervisor), with everyone's cursor or pointer showing:

- **Note**: typed notes with headings, bold/italic, highlights, bulleted lists, checklists (`[ ] ` starts one),
  quotes and code. Copy as text to reuse it elsewhere.
- **Whiteboard**: pen, highlighter, rectangle, ellipse, arrow, line, text and eraser, six colours and three
  sizes, a fill option for shapes; select to move or recolour, Delete to remove; pan (drag, Space or two-finger
  scroll) and zoom (pinch/⌘-scroll or the buttons, *Fit* shows everything); other people's strokes appear while
  they draw; download as PNG. Keys: V, H, P, M, R, O, A, L, T, E.
- **Sticky notes**: add with the button or a double-click, six colours, drag by the top bar, 👍 votes, find,
  *Tidy up* (grid by colour, most votes first) and copy all as a list.

Undo undoes only your own changes. Each note is a Yjs document in the same collab room as documents
(`/api/notes/:id/live`), stored as a `documents` row with a `note-text`, `note-board` or `note-stickies` template and
kept out of the Documents list. The editors are in `editor/notes.js` (built into `src/app/editor/notes.js`) and the
tab in `src/app/project-notes.js`. APIs: `GET/POST /api/projects/:id/notes`, `GET/PATCH/DELETE /api/notes/:id`.
Anyone on the project can add and rename notes; the author or the project owner deletes them.

## People and supervisors

The charcoal **+** on a project (Projects page or project header) adds teammates or a supervisor, invites someone
new by email, and changes roles. See [roles.md](roles.md) for supervisors, reviews and feature gating.

