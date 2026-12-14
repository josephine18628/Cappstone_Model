// Kowari's MCP server (Model Context Protocol, Streamable HTTP transport, JSON responses).
// One JSON-RPC message or a batch per POST; tools act as the person who owns the bearer token.
import { TOOLS, TOOL_BY_NAME, ToolError } from "./tools.js";
import { featuresFor, FEATURE_NAMES } from "../features.js";

// The feature each tool belongs to (feature gating applies to agents exactly as to the app)
const TOOL_FEATURE = {};
const groups = {
  documents: ["list_templates", "list_documents", "create_document", "read_document", "write_document", "replace_text", "add_image", "add_diagram_to_document", "update_document", "save_version", "document_history"],
  latex: ["write_latex_file", "compile_latex"],
  sheets: ["read_spreadsheet", "create_spreadsheet", "write_cells", "change_sheet", "add_chart"],
  research: ["search_papers", "get_paper", "search_github"],
  datasets: ["search_datasets", "get_dataset"],
  library: ["list_library", "save_paper", "create_collection"],
  projects: ["list_projects", "get_project", "create_project", "update_project", "list_milestones", "create_milestone", "update_milestone"],
  tasks: ["list_tasks", "my_tasks", "create_task", "update_task", "comment_on_task", "get_task", "project_progress"],
  messages: ["read_project_messages", "post_project_message"],
  github: ["project_repo", "create_project_repo", "list_repo_files", "read_repo_file", "write_repo_files", "repo_ci_runs", "repo_ci_run", "repo_ci_action", "repo_checks", "repo_deployments",
    "repo_issues", "create_repo_issue", "update_repo_issue", "comment_on_repo_issue", "repo_pull_requests", "create_pull_request", "review_pull_request", "merge_pull_request",
    "create_repo_branch", "repo_security_alerts", "repo_collaborators", "manage_repo"],
  diagrams: ["list_diagrams", "get_diagram", "create_diagram", "update_diagram"],
  files: ["list_files"],
};
for (const [feature, names] of Object.entries(groups)) for (const n of names) TOOL_FEATURE[n] = feature;
export { TOOL_FEATURE };

async function allowed(ctx) {
  if (!ctx.features) ctx.features = await featuresFor(ctx.env, ctx.user);
  return ctx.features;
}

export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
export const CALLS_PER_HOUR = 600;

const INSTRUCTIONS = `Kowari is a workspace for university capstone projects. With these tools you can work in the person's Kowari account:
- Documents: create them (blank, the Ashesi report template, or a general proposal template), read them as Markdown, and write into them: append, replace a section under a heading, insert after a heading, find and replace, add images and diagrams as numbered figures. Don't type heading or figure numbers; Kowari numbers them. Use 'Figure: caption' and 'Table: caption' lines for captions, and [[toc]] for a table of contents.
- Research: search papers and datasets, read a paper's conclusion, future work and limitations, and save papers to the library and collections.
- Projects: read a project and everything in it, update it, manage its milestones, and run its tasks (board statuses todo/doing/review/done, assignees, dates, checklists, comments), and see its progress.
- Spreadsheets: create them (blank or from a template), read their calculated values, write values and Excel formulas, insert or delete rows and columns, format cells and add live charts.
- GitHub (a project's repository): read and commit code, follow CI (GitHub Actions runs, failure logs, re-run or start workflows), checks and deployments, work on issues and pull requests (open, comment, review, merge), branches, and security alerts.
- Diagrams: create Mermaid, PlantUML, D2 or Graphviz diagrams, fix them if they don't render, and put them in documents.
Edits appear live for anyone with the document open and are recorded in its history, so they can be undone. Before rewriting a section, read it first.`;

const result = (id, value) => ({ jsonrpc: "2.0", id, result: value });
const failure = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

export function toolList(features) {
  return TOOLS.filter((t) => !features || !TOOL_FEATURE[t.name] || features[TOOL_FEATURE[t.name]]).map((t) => ({
    name: t.name,
    title: t.title,
    description: t.description,
    inputSchema: t.inputSchema,
    annotations: { title: t.title, readOnlyHint: Boolean(t.readOnly), destructiveHint: !t.readOnly && /replace|update|write/.test(t.name), idempotentHint: Boolean(t.readOnly), openWorldHint: /search|get_paper|get_dataset|add_image/.test(t.name) },
  }));
}

// ctx: { env, user, token, agentName, waitUntil }
export async function handleMessage(ctx, msg) {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return failure(msg && msg.id, -32600, "Invalid request");
  const isNotification = msg.id === undefined || msg.id === null;
  const params = msg.params || {};
  switch (msg.method) {
    case "initialize": {
      const asked = params.protocolVersion;
      return result(msg.id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false }, resources: {}, prompts: {} },
        serverInfo: { name: "kowari", title: "Kowari", version: "1.0.0", websiteUrl: "https://kowari.visiostudioworks.com" },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping": return isNotification ? null : result(msg.id, {});
    case "tools/list": return result(msg.id, { tools: toolList(await allowed(ctx)) });
    case "resources/list": return result(msg.id, { resources: [] });
    case "resources/templates/list": return result(msg.id, { resourceTemplates: [] });
    case "prompts/list": return result(msg.id, { prompts: [] });
    case "tools/call": return result(msg.id, await callTool(ctx, params.name, params.arguments || {}));
    default:
      if (msg.method.startsWith("notifications/")) return null;
      return isNotification ? null : failure(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

export async function callTool(ctx, name, args) {
  const tool = TOOL_BY_NAME[name];
  if (!tool) return { content: [{ type: "text", text: `Unknown tool: ${name}` }], isError: true };
  const started = Date.now();
  let ok = false;
  try {
    const features = await allowed(ctx);
    const feature = TOOL_FEATURE[name];
    if (feature && !features[feature]) throw new ToolError(`${FEATURE_NAMES[feature]} isn't available on this Kowari account.`);
    // Too many calls in the last hour: refuse politely (the agent can tell the person)
    const recent = await ctx.env.DB.prepare("SELECT COUNT(*) AS n FROM agent_calls WHERE user_id = ? AND created_at > ?").bind(ctx.user.id, Date.now() - 3600000).first();
    if (recent.n >= CALLS_PER_HOUR) throw new ToolError(`That's ${CALLS_PER_HOUR} actions in the last hour, Kowari's limit for agents. Try again a little later.`);
    const value = await tool.run(ctx, args && typeof args === "object" ? args : {});
    ok = true;
    return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }], structuredContent: value };
  } catch (err) {
    const message = err instanceof ToolError ? err.message : "Something went wrong in Kowari. Please try again.";
    if (!(err instanceof ToolError)) console.error("mcp tool failed", name, err && err.stack);
    return { content: [{ type: "text", text: message }], isError: true };
  } finally {
    const log = ctx.env.DB.prepare("INSERT INTO agent_calls (user_id, token_id, tool, ok, ms, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(ctx.user.id, ctx.token ? ctx.token.id : null, name, ok ? 1 : 0, Date.now() - started, Date.now()).run().catch(() => {});
    if (ctx.waitUntil) ctx.waitUntil(log);
    else await log;
  }
}
