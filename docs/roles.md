# Roles, feature gating and supervisors

## Feature gating

Every part of Kowari is a **feature** (`lib/features.js`): Idea Coach, idea research, voice input, paper search,
datasets, library, projects, tasks, messages, notes, team invites, reviews, documents, LaTeX, files, diagrams and
agents (MCP). Whether someone can use a feature is decided in this order:

1. **Admins** (`ADMIN_EMAILS`) can always use everything.
2. **Off for everyone** (a global switch) blocks it for everyone else.
3. **A personal exception** (allow or block) for that person.
4. **On for everyone** (a global switch) allows it.
5. Otherwise, **their role's preset**.

People choose their role during onboarding (student, postgraduate, supervisor, researcher, other); admins can
change it. Out of the box everyone has everything except that only supervisors give reviews, and supervisors don't
get the Idea Coach, idea research or voice input. Admins change any of this in **Admin → Roles**.

The gate is enforced on the server and reflected in the app:

- The middleware maps each page and API path to its feature (`gateFor`). An API call for a switched-off feature
  returns `403 { error, feature }`; a page redirects to the dashboard, which explains why.
- `/api/auth/me` returns the person's `role` and `features`. The sidebar, the project tabs and the dashboard's
  setup steps hide what they can't use (`data-feature` attributes and `Kowari.can(feature)`).
- Agents see and call only the MCP tools whose feature the person has. The whole MCP server is the `agents` feature.

Presets and global switches are cached per worker for 20 seconds, so changes reach everyone within a minute.

### Admin → Roles

- **Role cards** show how many people have each role and how many features it gets. Pick one to edit its preset
  with on/off switches; each switch notes when it differs from the default or is overridden for everyone.
- **People in that role**: search by name, email or school, then open someone's **access**: change their role, and
  for any feature choose **Block**, **Role default** or **Allow**. Each feature says whether they can use it and
  why ("supervisor preset", "allowed for this person", "off for everyone"…). The same panel opens from
  **Manage access** on a person in the Users tab.
- **Feature switches for everyone**: *Follow roles*, *On for everyone* (roll a feature out) or *Off for everyone*
  (pause it, for example while it's being fixed).

## Supervisors

A student adds their supervisor to a project with the charcoal **+** button (on the project card in Projects, or
in the project header): search a teammate, choose **As supervisor**, or type an email to invite someone new as
the supervisor. The same panel changes anyone's role on the project or removes them.

A supervisor on a project:

- sees the whole project (tasks, messages, notes, documents) and is marked with a badge;
- reviews documents: on any document or LaTeX project in that project, **Reviews** opens a panel to post a
  verdict (**Approved**, **Changes requested** or **Comment**), feedback and their own **tags** (created and
  deleted in the panel, e.g. "Strong methodology", "Cite more sources");
- needs the `reviews` feature (on in the supervisor preset; admins can allow it for anyone).

Students see reviews on the document (with a count of open ones on the button) and in **Supervisor reviews** at
the top of the project overview, and mark them resolved.

## Data

Migration `0018_roles_and_reviews.sql`:

| Table | |
|---|---|
| `project_members.role` | `member` or `supervisor` |
| `role_features` | preset overrides: role, feature, enabled |
| `user_features` | personal exceptions: user, feature, enabled, granted_by |
| `feature_flags` | global switches: `roles`, `on` or `off` |
| `document_reviews` | verdict, tags (JSON ids), body, resolved_at/by |
| `review_tags` | a supervisor's own tags (name, colour) |

APIs: `GET/PUT /api/admin/roles`, `GET/PUT /api/admin/users/:id/access`, `GET /api/admin/users?role=`,
`GET/POST /api/documents/:id/reviews`, `PATCH/DELETE /api/reviews/:id`, `GET/POST /api/review-tags`,
`DELETE /api/review-tags/:id`, `GET /api/projects/:id/reviews`, and `POST /api/projects/:id/members` with
`role`. Tests: `tests/roles.test.js`.
