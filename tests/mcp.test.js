import { test } from "node:test";
import assert from "node:assert/strict";
import { createD1 } from "./helpers/d1.js";
import { fakeRooms } from "./helpers/fake-room.js";
import { markdownToNodes, nodesToMarkdown } from "../lib/mcp/markdown.js";
import { handleMessage, toolList } from "../lib/mcp/server.js";
import { onRequest as mcpEndpoint } from "../functions/mcp.js";
import { createPersonalToken } from "../lib/agents.js";

const user = { id: "u1", name: "Ama Mensah", email: "ama@example.com", avatar: { style: "open-peeps", seed: "u1" } };

function setup() {
  const DB = createD1();
  DB.raw.prepare("INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, 'x', ?)").run(user.id, user.name, user.email, Date.now());
  const rooms = fakeRooms();
  const env = { DB, DOCS: rooms.DOCS };
  const ctx = { env, user, token: { id: "t1" }, agentName: "Claude" };
  let n = 0;
  const call = async (name, args) => {
    const res = await handleMessage(ctx, { jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } });
    return res.result;
  };
  return { env, ctx, rooms, call, DB };
}

const ok = (r) => {
  assert.equal(r.isError, undefined, r.content && r.content[0].text);
  return r.structuredContent;
};

test("Markdown becomes Kowari blocks and back, including captions, contents and page breaks", () => {
  const md = "# Introduction\n\nSome **bold** and *italic* text with a [link](https://example.org).\n\n- one\n- two\n  - nested\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n![Chart](https://example.org/c.png)\n\nFigure: The system\n\n[[toc]]\n\n<!-- pagebreak -->";
  const nodes = markdownToNodes(md);
  assert.deepEqual(nodes.map((n) => n.type), ["heading", "paragraph", "bulletList", "table", "image", "paragraph", "tocBlock", "pageBreak"]);
  assert.deepEqual(nodes[5].attrs, { kind: "figure", textAlign: "center" });
  assert.equal(nodes[2].content[1].content[1].type, "bulletList", "nested list lives in its item");
  assert.deepEqual(nodes[1].content[3].marks, [{ type: "italic" }]);
  assert.equal(nodesToMarkdown(nodes), md.replace("- two\n  - nested", "- two\n  - nested"));
  // Unsafe links are dropped, the text kept
  assert.equal(markdownToNodes("[x](javascript:alert(1))")[0].content[0].marks, undefined);
});

test("the server describes itself and lists its tools, with no idea tools", async () => {
  const { ctx } = setup();
  const init = await handleMessage(ctx, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test" } } });
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.equal(init.result.serverInfo.name, "kowari");
  assert.equal(await handleMessage(ctx, { jsonrpc: "2.0", method: "notifications/initialized" }), null);
  const names = toolList().map((t) => t.name);
  for (const n of ["create_document", "write_document", "add_image", "search_papers", "create_milestone", "create_diagram"]) assert.ok(names.includes(n), n);
  assert.ok(!names.some((n) => /idea/.test(n)), "no idea generation for agents");
  assert.equal(toolList().find((t) => t.name === "read_document").annotations.readOnlyHint, true);
  const unknown = await handleMessage(ctx, { jsonrpc: "2.0", id: 2, method: "nope" });
  assert.equal(unknown.error.code, -32601);
});

test("an agent creates an Ashesi report, fills a section and adds an image, through the live room", async () => {
  const { call, rooms, DB } = setup();
  const created = ok(await call("create_document", { title: "Twi reading tutor", template: "ashesi" }));
  assert.match(created.url, /\/doc\?id=/);
  assert.match(created.outline, /- Introduction\n {2}- Background/);

  ok(await call("write_document", { document_id: created.id, mode: "replace_section", heading: "background", markdown: "Most pupils in Kumasi read **Twi** at home.\n\n- 60% read below grade level" }));
  ok(await call("add_image", { document_id: created.id, image_base64: "iVBORw0KGgo=", mime_type: "image/png", caption: "Reading levels", heading: "Background" }));

  const read = ok(await call("read_document", { document_id: created.id, section: "Background" }));
  assert.equal(read.content, "## Background\n\nMost pupils in Kumasi read **Twi** at home.\n\n- 60% read below grade level\n\n![Reading levels](embedded-image)\n\nFigure: Reading levels");
  // The template was filled in once, with the owner's name on the cover
  const content = rooms.content(created.id);
  assert.ok(JSON.stringify(content).includes("Ama Mensah"));
  assert.equal(content.filter((n) => n.type === "heading" && n.content[0].text === "Background").length, 1);
  // Edits are attributed to the person, via the agent
  assert.ok(rooms.edits.every((e) => e.user.name === "Ama Mensah (via Claude)"));
  assert.equal(DB.raw.prepare("SELECT COUNT(*) AS n FROM agent_calls WHERE ok = 1").get().n, 4);
});

test("writing under a heading that doesn't exist explains which headings there are", async () => {
  const { call } = setup();
  const doc = ok(await call("create_document", { title: "Notes", markdown: "# Plan\n\nFirst ideas." }));
  const r = await call("write_document", { document_id: doc.id, mode: "append_to_section", heading: "Results", markdown: "x" });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /No heading matches “Results”[\s\S]*- Plan/);
  ok(await call("replace_text", { document_id: doc.id, find: "First", replace: "Early" }));
  assert.match(ok(await call("read_document", { document_id: doc.id })).content, /Early ideas\./);
});

test("agents only reach what the person can: someone else's document is not found", async () => {
  const { call, DB } = setup();
  DB.raw.prepare("INSERT INTO users (id, name, email, password_hash, created_at) VALUES ('u2', 'Kofi', 'kofi@example.com', 'x', 0)").run();
  DB.raw.prepare("INSERT INTO documents (id, owner_id, title, template, created_at, updated_at) VALUES ('d2', 'u2', 'Private', 'blank', 0, 0)").run();
  const r = await call("read_document", { document_id: "d2" });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /not found/i);
});

test("projects and milestones through tools", async () => {
  const { call } = setup();
  const p = ok(await call("create_project", { title: "Reading tutor", description: "Offline Twi tutor", stage: "proposal" }));
  const m = ok(await call("create_milestone", { project_id: p.id, title: "Ethics approval", due_date: "2027-02-01" }));
  ok(await call("update_milestone", { milestone_id: m.milestone.id, status: "done" }));
  const list = ok(await call("list_milestones", { project_id: p.id }));
  assert.equal(list.milestones[0].status, "done");
  const projects = ok(await call("list_projects", {}));
  assert.deepEqual(projects.projects.map((x) => x.title), ["Reading tutor"]);
});

test("the HTTP endpoint needs a valid bearer token and points clients at OAuth discovery", async () => {
  const { env } = setup();
  const post = (body, token) => mcpEndpoint({ request: new Request("https://kowari.test/mcp", { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }), env });
  const denied = await post({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.equal(denied.status, 401);
  assert.match(denied.headers.get("WWW-Authenticate"), /resource_metadata="https:\/\/kowari\.test\/\.well-known\/oauth-protected-resource"/);
  const { token } = await createPersonalToken(env, user.id, "Claude Code");
  const res = await post([{ jsonrpc: "2.0", id: 1, method: "tools/list" }, { jsonrpc: "2.0", method: "notifications/initialized" }], token);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.length, 1, "notifications get no reply");
  assert.ok(body[0].result.tools.length > 20);
  const note = await post({ jsonrpc: "2.0", method: "notifications/initialized" }, token);
  assert.equal(note.status, 202);
});

test("agents plan and move tasks, and their changes are attributed", async () => {
  const { call, DB } = setup();
  const p = ok(await call("create_project", { title: "Tutor" }));
  const t = ok(await call("create_task", { project_id: p.id, title: "Draft consent form", due_date: "2027-01-10", priority: "high", checklist: ["English", "Twi"], assignee_email: "ama@example.com" }));
  const moved = ok(await call("update_task", { task_id: t.id, status: "doing", checklist: [{ text: "English", done: true }, { text: "Twi", done: false }] }));
  assert.equal(moved.task.status, "doing");
  ok(await call("comment_on_task", { task_id: t.id, body: "English version done" }));
  const list = ok(await call("list_tasks", { project_id: p.id, status: "doing" }));
  assert.equal(list.tasks[0].checklist[0].done, true);
  const mine = ok(await call("my_tasks", {}));
  assert.equal(mine.tasks[0].title, "Draft consent form");
  const detail = ok(await call("get_task", { task_id: t.id }));
  assert.ok(detail.history.every((h) => h.by === "Ama Mensah (via Claude)"));
  const progress = ok(await call("project_progress", { project_id: p.id }));
  assert.equal(progress.totals.open, 1);
  assert.equal(DB.raw.prepare("SELECT actor FROM project_activity WHERE kind = 'commented'").get().actor, "Ama Mensah (via Claude)");
});

test("agents read and post project messages, labelled as sent via the agent", async () => {
  const { call } = setup();
  const p = ok(await call("create_project", { title: "Chat" }));
  ok(await call("post_project_message", { project_id: p.id, body: "Weekly summary: 3 tasks done 🎉" }));
  const read = ok(await call("read_project_messages", { project_id: p.id }));
  assert.equal(read.messages[0].from, "Ama Mensah (via Claude)");
  assert.equal(read.messages[0].text, "Weekly summary: 3 tasks done 🎉");
});

test("agents create an Ashesi LaTeX project, add a chapter and compile it", async () => {
  const { call, rooms } = setup();
  const created = ok(await call("create_document", { title: "Tutor report", template: "latex-ashesi" }));
  assert.match(created.url, /\/tex\?id=/);
  assert.ok(created.files.includes("chapters/introduction.tex"));
  ok(await call("write_latex_file", { document_id: created.id, path: "chapters/methodology.tex", content: "\\chapter{Methodology}\nWe interview teachers." }));
  const main = ok(await call("read_document", { document_id: created.id }));
  ok(await call("write_latex_file", { document_id: created.id, path: "main.tex", content: main.content.replace("\\input{chapters/requirements}", "\\input{chapters/requirements}\n\\input{chapters/methodology}") }));
  const read = ok(await call("read_document", { document_id: created.id, file: "main.tex" }));
  assert.match(read.content, /\\input\{chapters\/methodology\}/);
  assert.match(read.content, /\\newcommand\{\\authorname\}\{Ama Mensah\}/, "the owner's name is filled in");
  const w = await call("write_document", { document_id: created.id, markdown: "x" });
  assert.match(w.content[0].text, /write_latex_file/);
  // Compile with a stand-in compiler
  const real = globalThis.fetch;
  let sent = null;
  globalThis.fetch = async (url, init) => { sent = JSON.parse(init.body); return new Response(new Uint8Array([37, 80, 68, 70]), { status: 201, headers: { "Content-Type": "application/pdf" } }); };
  try {
    const c = ok(await call("compile_latex", { document_id: created.id }));
    assert.equal(c.ok, true);
    assert.ok(sent.resources.some((r) => r.path === "main.tex" && r.main));
    assert.ok(sent.resources.some((r) => r.path === "ashesi-logo.png" && r.url));
  } finally { globalThis.fetch = real; }
  assert.ok(rooms.edits.length >= 3);
});
