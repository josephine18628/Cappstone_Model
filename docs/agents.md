# Agents (MCP)

Kowari is an MCP server, so people can connect Claude, ChatGPT, Claude Code, Cursor or any other MCP client and let it work in their account: write in their documents, find and save papers, keep projects and milestones up to date, and draw diagrams. Agents act as the person, with exactly their access. **Idea generation is not available to agents**: there are no Idea Coach tools, and project details include only the chosen idea's summary, never the idea chats.

Endpoint: `https://kowari.visiostudioworks.com/mcp` (Streamable HTTP; JSON responses; batches allowed).

## Connecting

Connected apps are shown with their official marks (Claude, ChatGPT/OpenAI, Cursor, Windsurf, Gemini, GitHub Copilot, VS Code, Zed, Perplexity, Cline, Goose) on the consent page, in Settings and on the admin dashboard (`src/app/agent-logos.js`; marks from LobeHub Icons, MIT, and Simple Icons, CC0; the VS Code icon is Microsoft's). Other apps get a lettered tile.


| Client | How |
| --- | --- |
| Claude, ChatGPT (connectors) | Add the URL as a custom connector. The app discovers OAuth, the person signs in and approves on `/connect`. |
| Claude Code | `claude mcp add --transport http kowari https://kowari.visiostudioworks.com/mcp`, then `/mcp` to sign in. Or add `--header "Authorization: Bearer <token>"`. |
| Cursor, VS Code, others | `{ "mcpServers": { "kowari": { "url": ".../mcp", "headers": { "Authorization": "Bearer <token>" } } } }` |

the Agents page shows these instructions, creates personal access tokens (shown once), lists connected apps with Disconnect, and lists what agents did recently.

## Authentication

- **OAuth 2.1** for apps: discovery at `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server` (served by the middleware); dynamic client registration (`POST /oauth/register`); authorization code with **PKCE S256 required** (`/oauth/authorize` → consent page `/connect` → `POST /api/oauth/approve`); `POST /oauth/token` for `authorization_code` and `refresh_token`; `POST /oauth/revoke`. Redirects must be https, http on localhost, or an app scheme, and must match what the client registered. Access tokens last 1 hour and refresh tokens 90 days. Refresh tokens are single-use, and each refresh retires the grant's earlier access tokens.
- **Personal access tokens** (`kow_…`), up to 20 per person.
- All tokens are stored as SHA-256 hashes (`api_tokens`), like sessions. A missing or invalid token gets `401` with `WWW-Authenticate: Bearer resource_metadata="…"`, which is how clients find the OAuth server.
- Limit: 600 tool calls per person per hour. Every call is logged in `agent_calls` (tool, success, duration), which feeds Settings and the admin dashboard's Agents tab.

## Tools

| Area | Tools |
| --- | --- |
| You | `get_me` |
| Documents | `list_templates`, `list_documents`, `create_document`, `read_document`, `write_document`, `replace_text`, `add_image`, `add_diagram_to_document`, `update_document`, `save_version`, `document_history` |
| LaTeX | `write_latex_file`, `compile_latex` (plus `create_document` with `latex-ashesi`, `latex-ieee` or `latex-article`, and `read_document` with `file`) |
| GitHub | `project_repo`, `create_project_repo`, `list_repo_files`, `read_repo_file`, `write_repo_files` (as the person, with their own GitHub connection) |
| Research | `search_papers`, `get_paper` (with `read_full_text`: conclusion, future work and limitations from HTML, CORE, PDF or OCR), `search_datasets`, `get_dataset`, `search_github` (projects already built on GitHub) |
| Library | `list_library`, `save_paper`, `create_collection` |
| Projects | `list_projects`, `get_project`, `create_project`, `update_project`, `list_milestones`, `create_milestone`, `update_milestone` |
| Tasks | `list_tasks`, `my_tasks`, `create_task`, `update_task`, `comment_on_task`, `get_task`, `project_progress` |
| Messages | `read_project_messages`, `post_project_message` (posted as the person, labelled "via Claude") |
| Diagrams | `list_diagrams`, `get_diagram`, `create_diagram`, `update_diagram` (render errors are returned so the agent can fix the source) |
| Files, team | `list_files`, `list_team` |

Every tool calls the same API handler the app uses (`lib/mcp/tools.js`, `call()`), so owner/teammate access, validation and limits are identical.

## Writing into documents

Documents live in the `kowari-collab` Durable Object as Yjs. Agent edits go **through the live room** (`collab/content.js`, internal `GET /__api/content` and `POST /__api/apply`), so:
- anyone with the document open sees the change immediately;
- the edit is recorded in History as "Name (via Claude)";
- anything that removes text (`replace_all`, `replace_section`, `replace_text`) saves a version first, so it can be restored.

`collab/content.js` converts between ProseMirror JSON and the Yjs shape Tiptap's binding uses. Each node becomes a `Y.XmlElement` with its attributes. Runs of text become a `Y.XmlText` whose formatting attributes are the marks; overlapping marks such as comments are stored as `name--hash`. Section edits find a heading by text, ignoring case and numbering. A section runs until the next heading at the same or a higher level.

Agents write **Markdown** (`lib/mcp/markdown.js`): headings, emphasis, links, lists (nested), quotes, code, tables and images, plus Kowari's own blocks:

| Markdown | Becomes |
| --- | --- |
| `Figure: caption` / `Table: caption` | a numbered figure or table caption (and an entry in the lists of figures/tables) |
| `[[toc]]`, `[[figures]]`, `[[tables]]` | contents, list of figures, list of tables |
| `<!-- pagebreak -->` | a page break |

Heading and caption numbers are added by the editor, so agents never type them. A new document's template is normally filled in by the first browser to open it. When an agent reaches the document first, the template is filled in on the server instead (`ensureInitialized`), with the owner's name on the cover. Images are copied into the document as data (up to 2 MB) so they print and export.

## Tests

`tests/mcp.test.js`:
- Markdown round trips
- protocol handling
- the full "create an Ashesi report, fill a section, add a figure" flow through a fake room running the real `collab/content.js`
- access checks
- project and milestone tools
- the HTTP endpoint

`tests/agents.test.js`:
- discovery documents and redirect rules
- the whole OAuth flow: registration, consent, PKCE failure and success, refresh, reuse refusal, disconnect
- personal tokens

## The Agents page

`/agents` (in the sidebar; hidden when the `agents` feature is off) lists the assistants Kowari supports: Claude,
ChatGPT, Claude Code, Cursor, VS Code and any other MCP app. Each card shows whether it's connected and when it was
last used, and **How do I set this up?** opens a step-by-step guide (`src/app/agents.js`):

- The steps explain where to click in that app, with the MCP URL and commands ready to copy. Apps that use a token
  can create one inside the guide; it's shown once and filled into the snippets.
- The last step waits for the agent: the page polls `/api/account/agents` every 3 seconds and treats a new app
  connection, a token or app used since the guide opened, or any agent call since then as connected. It then shows
  a congratulations screen with things to try. If nothing arrives, *Check again* and troubleshooting tips appear.
- `/agents?setup=claude` (or `chatgpt`, `claude-code`, `cursor`, `vscode`, `other`) opens a guide directly.

Below the cards: connected apps (disconnect), personal access tokens (create, revoke), and what agents did recently.

