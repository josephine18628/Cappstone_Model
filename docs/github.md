# GitHub repositories for projects

A project can have a GitHub repository. Its owner creates one (on their GitHub account, with a README from the
project) or links one they already have; everyone on the project then sees it in the project's **Code** tab:
folders, files, a README preview, branches and recent commits. Owners and teammates edit files, add files and
commit; supervisors read. Agents connected to Kowari can do the same (MCP tools below).

## How it works

- **A GitHub App acting for each person.** Kowari never shares one person's GitHub access with someone else:
  every read and commit uses the GitHub account of the person doing it, so GitHub's own permissions apply (a
  teammate must have access to the repository on GitHub to commit).
- **Sign-in** is GitHub's web flow with `state` (forgery protection, single use, ten minutes, tied to the person
  who started it) and PKCE (S256). `/api/github/connect?return=…` starts it; `/api/github/callback` finishes it and
  returns to the page the person came from (same-site paths only).
- **Tokens** expire after 8 hours and are refreshed a minute early; each refresh replaces both tokens (refresh
  tokens last 6 months). They're stored encrypted with AES-256-GCM (`lib/crypto.js`, key `KOWARI_SECRET_KEY`).
  A revoked grant or expired refresh token forgets the account, and the person connects again.
- **Disconnecting** (Settings → GitHub) revokes Kowari's authorization on GitHub, then deletes the tokens.
- **Public repositories** can be read by people who haven't connected, using Kowari's read-only search token
  (`GITHUB_TOKEN`). Private ones need the person's own connection.
- **Edits are safe:** a file is saved with the version (sha) that was opened; if it changed on GitHub meanwhile,
  the commit is refused with a clear message. Several files commit together through the Git Data API (blobs →
  tree → commit → move the branch).

## Who can do what

| | Create / link / unlink, repository details, invite collaborators | Read code, CI, checks, deployments, issues, pull requests | Commit, branches, issues, pull requests (open, review, merge), re-run/cancel/start CI, security alerts |
|---|---|---|---|
| Project owner | yes (GitHub connected) | yes | yes |
| Teammate | no | yes (connected, or a public repository) | yes (connected, with access on GitHub) |
| Supervisor | no | yes | no |

## Beyond the files: the Code tab's sections

Besides **Files**, the Code tab has **Actions** (workflow runs with status; a run's jobs and steps, the failing
step and the end of its log; re-run failed jobs, re-run all, cancel; start a workflow that has a
`workflow_dispatch` trigger; a link to open the repository in a Codespace), **Issues** (list, open, read with
comments, comment, close and reopen), **Pull requests** (list; create a branch and open a pull request; read one
with its changed files and diffs, reviews and checks; comment, approve, request changes, merge by squash, merge
commit or rebase) and **Security** (open Dependabot, code scanning and secret scanning alerts; never the secret
itself). The code is in `lib/github-work.js`, `functions/api/projects/[id]/repo/work.js` and
`src/app/project-code-work.js`.

### The app's permissions, and what each is used for

| Permission | Access | Used for |
|---|---|---|
| Contents (code) | read and write | Files, commits, branches, merging |
| Metadata | read | Everything (automatic) |
| Actions | read and write | CI runs, logs, re-run, cancel, start workflows |
| Checks, Commit statuses | read | Checks on commits and pull requests |
| Deployments | read | Deployments and their URLs |
| Issues | read and write | Issues and comments |
| Pull requests | read and write | Pull requests, reviews, merging |
| Administration | read and write | Creating repositories, details and topics, inviting collaborators (owner only) |
| Dependabot alerts, Security events (code scanning), Secret scanning alerts | read (Dependabot and code scanning also write) | The Security section |
| Codespaces | read and write | Not called through the API; the Code tab links to `codespaces.new`, where GitHub asks the person to confirm |

Kowari never deletes a repository or rewrites history, even though Administration allows deleting. When GitHub
answers "Resource not accessible by integration", the person sees which permission the app is missing. Changing
files under `.github/workflows/` needs the **Workflows** permission, which the app doesn't have yet; add it if
agents or students should edit workflow files from Kowari. Each installation must accept new permissions on
GitHub before they apply.

The whole feature is the **GitHub repositories** switch in Admin → Roles (`github`).

## API

`GET/DELETE /api/github/account`, `GET /api/github/repos` (repositories the Kowari app can reach),
`GET /api/github/connect`, `GET /api/github/callback`; per project: `GET/POST/DELETE /api/projects/:id/repo`
(`POST { action: "create" | "link" }`), `GET …/repo/tree?path=&ref=&branches=1`, `GET/PUT …/repo/file`,
`POST …/repo/commit { files: [{ path, content } | { path, delete: true }], message }`, `GET …/repo/commits`.
Commits show in the project's activity feed, linked to GitHub.

`GET …/repo/work?kind=runs|run&id=|checks&ref=|deployments|issues|issue&number=|pulls|pull&number=|security` and
`POST …/repo/work { action: rerun_failed | rerun_all | cancel | dispatch | create_issue | update_issue | comment |
create_pull | review | merge | create_branch, … }`.

MCP tools (feature `github`): `project_repo`, `create_project_repo`, `list_repo_files`, `read_repo_file`,
`write_repo_files` (one commit, up to 50 files), `repo_ci_runs`, `repo_ci_run` (with failure logs),
`repo_ci_action` (rerun_failed, rerun_all, cancel, run_workflow), `repo_checks`, `repo_deployments`, `repo_issues`,
`create_repo_issue`, `update_repo_issue`, `comment_on_repo_issue`, `repo_pull_requests` (with diffs),
`create_pull_request`, `review_pull_request`, `merge_pull_request`, `create_repo_branch`, `repo_security_alerts`,
`repo_collaborators`, `manage_repo` (owner: details, topics, invite a collaborator).

## Setting it up

1. **Create the GitHub App** (github.com → Settings → Developer settings → GitHub Apps → New GitHub App):
   - Name: e.g. `Kowari` (or `Kowari Projects` if taken); Homepage URL: `https://kowari.visiostudioworks.com`
   - Callback URL: `https://kowari.visiostudioworks.com/api/github/callback`
   - Keep **Expire user authorization tokens** on; turn on **Request user authorization (OAuth) during installation**
   - Webhook: untick **Active**
   - Repository permissions: see the table above. At least **Contents: Read and write**, **Administration: Read
     and write** (to create repositories) and **Metadata: Read-only** (automatic); the Code tab's other sections
     need Actions, Checks, Commit statuses, Deployments, Issues, Pull requests and the security permissions.
     No account permissions.
   - Where can it be installed: **Any account**
2. After creating it: note the **Client ID** and the app's **public link** name (the slug in
   `github.com/apps/<slug>`), and **Generate a new client secret**.
3. Put the public values in `wrangler.toml` (`GITHUB_APP_CLIENT_ID`, `GITHUB_APP_SLUG`) and the secrets in the
   Pages project:
   ```
   npx wrangler pages secret put GITHUB_APP_CLIENT_SECRET --project-name kowari
   openssl rand -base64 32 | npx wrangler pages secret put KOWARI_SECRET_KEY --project-name kowari
   ```
4. Redeploy, then check **Admin → Status → GitHub connection (Kowari app)**: it confirms the app exists, that GitHub
   accepts the client ID and secret together, and that tokens can be encrypted.

`KOWARI_SECRET_KEY` encrypts every stored token: changing it means everyone connects GitHub again.
