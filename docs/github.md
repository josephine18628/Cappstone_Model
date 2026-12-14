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

| | Create / link / unlink | Read | Commit |
|---|---|---|---|
| Project owner | yes (GitHub connected) | yes | yes |
| Teammate | no | yes (connected, or a public repository) | yes (connected, with access on GitHub) |
| Supervisor | no | yes | no |

The whole feature is the **GitHub repositories** switch in Admin → Roles (`github`).

## API

`GET/DELETE /api/github/account`, `GET /api/github/repos` (repositories the Kowari app can reach),
`GET /api/github/connect`, `GET /api/github/callback`; per project: `GET/POST/DELETE /api/projects/:id/repo`
(`POST { action: "create" | "link" }`), `GET …/repo/tree?path=&ref=&branches=1`, `GET/PUT …/repo/file`,
`POST …/repo/commit { files: [{ path, content } | { path, delete: true }], message }`, `GET …/repo/commits`.
Commits show in the project's activity feed, linked to GitHub.

MCP tools (feature `github`): `project_repo`, `create_project_repo`, `list_repo_files`, `read_repo_file`,
`write_repo_files` (one commit, up to 50 files).

## Setting it up

1. **Create the GitHub App** (github.com → Settings → Developer settings → GitHub Apps → New GitHub App):
   - Name: e.g. `Kowari` (or `Kowari Projects` if taken); Homepage URL: `https://kowari.visiostudioworks.com`
   - Callback URL: `https://kowari.visiostudioworks.com/api/github/callback`
   - Keep **Expire user authorization tokens** on; turn on **Request user authorization (OAuth) during installation**
   - Webhook: untick **Active**
   - Repository permissions: **Contents: Read and write**, **Administration: Read and write** (to create
     repositories), **Metadata: Read-only** (automatic). No account permissions.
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
