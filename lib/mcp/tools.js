// The tools Kowari offers agents over MCP. Each one goes through the same API handlers the app uses,
// so permissions (owner, project teammates), validation and limits are identical. Idea generation is
// deliberately not available to agents.
import { markdownToNodes, nodesToMarkdown } from "./markdown.js";
import { documentAccess, toRoom, editorPath, isSheet } from "../documents.js";
import { SHEET_TEMPLATES } from "../sheets/templates.js";

import { parseRange, parseA1, a1, colIndex, colName } from "../sheets/address.js";
import { evaluateWorkbook, display, isError } from "../sheets/server.js";
import { diagramAccess, render, TYPES as DIAGRAM_TYPES } from "../diagrams.js";
import { ASHESI_TEMPLATE, PROPOSAL_TEMPLATE } from "../../editor/templates.js";
import { TEX_TEMPLATES } from "../../editor/tex-templates.js";
import { buildRequest, parseLog, COMPILE_URL } from "../latex.js";
import { realTools } from "../ideas/tools.js";
import { loadProfile } from "../ideas/store.js";
import { APP_ORIGIN } from "../team.js";
import { searchRepos, searchAllowance } from "../github.js";
import { projectRepo, need } from "../project-repo.js";
import { createRepo, repoName, readmeFor, listFolder, readFile, commitFiles, recentCommits, safeRepoPath, GitHubAppError } from "../github-app.js";
import { workflows, workflowRuns, workflowRun, rerunRun, cancelRun, dispatchWorkflow, commitChecks, deployments, listIssues, getIssue, createIssue, updateIssue, commentOn, listPulls, getPull, createPull, mergePull, reviewPull, createBranch, securityAlerts, collaborators, invitations, addCollaborator, updateRepo } from "../github-work.js";
import { cleanFiles } from "../../functions/api/projects/[id]/repo/commit.js";

// A project's repository as the person using the agent (their own GitHub connection)
async function repoFor(ctx, projectId, what) {
  try {
    return need(await projectRepo(ctx.env, String(projectId || ""), ctx.user), what);
  } catch (err) {
    throw new ToolError(err.code === "not_connected" ? `${err.message} They can do it in Kowari: open the project's Code tab.` : err.message);
  }
}
const gitTool = (fn) => async (ctx, a) => {
  try {
    return await fn(ctx, a);
  } catch (err) {
    if (err instanceof ToolError) throw err;
    throw new ToolError(err instanceof GitHubAppError || err.status ? err.message : "GitHub didn't respond.");
  }
};

import * as documents from "../../functions/api/documents/index.js";
import * as document from "../../functions/api/documents/[id]/index.js";
import * as history from "../../functions/api/documents/[id]/history.js";
import * as paperSearch from "../../functions/api/papers/search.js";
import * as paperGet from "../../functions/api/papers/paper.js";
import * as datasetSearch from "../../functions/api/datasets/search.js";
import * as datasetGet from "../../functions/api/datasets/dataset.js";
import * as library from "../../functions/api/library/index.js";
import * as bookmarks from "../../functions/api/library/bookmarks.js";
import * as collections from "../../functions/api/library/collections/index.js";
import * as collectionPapers from "../../functions/api/library/collections/[id]/papers.js";
import * as projects from "../../functions/api/projects/index.js";
import * as project from "../../functions/api/projects/[id]/index.js";
import * as overview from "../../functions/api/projects/[id]/overview.js";
import * as milestones from "../../functions/api/milestones/index.js";
import * as milestone from "../../functions/api/milestones/[id].js";
import * as diagrams from "../../functions/api/diagrams/index.js";
import * as diagram from "../../functions/api/diagrams/[id]/index.js";
import * as files from "../../functions/api/files/index.js";
import * as team from "../../functions/api/team/index.js";
import * as projectTasks from "../../functions/api/projects/[id]/tasks.js";
import * as projectInsights from "../../functions/api/projects/[id]/insights.js";
import * as taskOne from "../../functions/api/tasks/[id]/index.js";
import * as taskComments from "../../functions/api/tasks/[id]/comments.js";
import * as myTasks from "../../functions/api/tasks/mine.js";
import * as projectMessages from "../../functions/api/projects/[id]/messages/index.js";
import { plainText } from "../messages.js";

export class ToolError extends Error {}

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const link = (path) => `${APP_ORIGIN}${path}`;

// Call an app API handler as this person
async function call(ctx, mod, method, { path = "/api", query = {}, body, params = {} } = {}) {
  const handler = mod[`onRequest${method[0]}${method.slice(1).toLowerCase()}`];
  const url = new URL(path, APP_ORIGIN);
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  const request = new Request(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json", Origin: APP_ORIGIN } : { Origin: APP_ORIGIN },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const actor = ctx.agentName ? `${ctx.user.name} (via ${ctx.agentName})` : undefined;
  const res = await handler({ request, env: ctx.env, data: { user: ctx.user, actor, agent: ctx.agentName }, params, waitUntil: ctx.waitUntil || (() => {}) });
  const type = res.headers.get("Content-Type") || "";
  const data = type.includes("json") ? await res.json().catch(() => ({})) : {};
  if (!res.ok) throw new ToolError(data.error || `That didn't work (${res.status}).`);
  return data;
}

// Talk to a document's live room (content, edits) as this person, labelled with the agent's name
async function room(ctx, docId, path, body) {
  const who = { ...ctx.user, name: ctx.agentName ? `${ctx.user.name} (via ${ctx.agentName})` : ctx.user.name };
  const request = new Request(link("/internal"), { method: body ? "POST" : "GET", headers: body ? { "Content-Type": "application/json" } : {} });
  const res = await toRoom(ctx.env, request, docId, who, path, body ? JSON.stringify(body) : undefined);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new ToolError(data.error || "The document couldn't be updated.");
    err.headings = data.headings;
    throw err;
  }
  return data;
}

async function openDocument(ctx, id) {
  const access = await documentAccess(ctx.env, String(id || ""), ctx.user);
  if (!access) throw new ToolError("Document not found, or you don't have access to it.");
  return access;
}

// A new document's template is normally filled in by the first browser to open it; agents fill it here
async function ensureInitialized(ctx, doc) {
  const state = await room(ctx, doc.id, "/__api/content");
  if (state.initialized) return state;
  const owner = await ctx.env.DB.prepare("SELECT name FROM users WHERE id = ?").bind(doc.owner_id).first();
  if (isSheet(doc.template)) {
    await room(ctx, doc.id, "/__api/apply", { edits: [{ op: "sheet_init", template: doc.template }] });
    return room(ctx, doc.id, "/__api/content");
  }
  if (isLatexDoc(doc)) {
    const t = TEX_TEMPLATES[doc.template] || TEX_TEMPLATES["latex-article"];
    await room(ctx, doc.id, "/__api/apply", { edits: [{ op: "latex_init", files: t.files({ name: (owner && owner.name) || ctx.user.name, title: doc.title, year: new Date().getFullYear() }), main: t.main, template: doc.template }] });
    return room(ctx, doc.id, "/__api/content");
  }
  const seed = doc.seed ? JSON.parse(doc.seed) : null;
  const name = (owner && owner.name) || ctx.user.name;
  const meta = { initialized: true };
  let nodes = [];
  if (doc.template === "ashesi") { Object.assign(meta, { numbering: "chapters", style: "ashesi", cover: true }); nodes = ASHESI_TEMPLATE(name, seed).content; }
  else if (doc.template === "proposal") { Object.assign(meta, { numbering: "chapters", cover: true }); nodes = PROPOSAL_TEMPLATE(name, seed).content; }
  // Only fill in an empty document (never overwrite something written before the flag existed)
  const edits = nodes.length && !state.content.some((n) => n.content && n.content.length) ? [{ op: "replace", nodes }] : [];
  return room(ctx, doc.id, "/__api/apply", { meta, edits });
}

const isLatexDoc = (doc) => String(doc.template || "").startsWith("latex-");
const docUrl = (doc) => link(`${editorPath(doc.template)}?id=${doc.id}`);

// ---------- spreadsheets ----------
async function openSheet(ctx, docId) {
  const access = await openDocument(ctx, docId);
  if (!isSheet(access.doc.template)) throw new ToolError("This isn't a spreadsheet.");
  if (access.role !== "owner" && access.role !== "editor") throw new ToolError("You can't edit this spreadsheet.");
  await ensureInitialized(ctx, access.doc);
  return access;
}
const touch = (ctx, doc) => call(ctx, document, "PATCH", { path: `/api/documents/${doc.id}`, params: { id: doc.id }, body: {} }).catch(() => {});
// A value as the sheet shows it, kept as a number/boolean when it's plain
function shownValue(v, nf) {
  if (isError(v)) return v.error;
  if (v === null || v === undefined) return "";
  if (typeof v === "number" && (!nf || nf === "General")) return Number.isInteger(v) ? v : Number(v.toPrecision(12));
  return typeof v === "boolean" ? v : display(v, nf).text;
}
const MAX_READ_CELLS = 6000;
function sheetTable(s, calc, rg, withFormulas) {
  let rows = 0, cols = 0;
  for (const k of Object.keys(s.cells || {})) { const [r, c] = k.split(":").map(Number); rows = Math.max(rows, r + 1); cols = Math.max(cols, c + 1); }
  const area = rg ? { r1: rg.r1, c1: rg.c1, r2: Math.min(rg.r2, Math.max(rows - 1, rg.r1)), c2: Math.min(rg.c2, Math.max(cols - 1, rg.c1)) } : { r1: 0, c1: 0, r2: rows - 1, c2: cols - 1 };
  const width = area.c2 - area.c1 + 1;
  const maxRows = Math.max(1, Math.floor(MAX_READ_CELLS / Math.max(1, width)));
  const lastRow = Math.min(area.r2, area.r1 + maxRows - 1);
  const out = [];
  const formulas = [];
  for (let r = area.r1; r <= lastRow; r++) {
    const row = [];
    for (let c = area.c1; c <= area.c2; c++) {
      const input = s.cells[`${r}:${c}`];
      row.push(shownValue(calc.value(s.id, r, c), ((s.styles || {})[`${r}:${c}`] || {}).nf));
      if (withFormulas && input && input[0] === "=") formulas.push({ ref: a1(r, c), formula: input });
    }
    out.push(row);
  }
  return {
    name: s.name, usedRange: rows ? `A1:${a1(rows - 1, cols - 1)}` : null,
    range: rows ? `${a1(area.r1, area.c1)}:${a1(lastRow, area.c2)}` : null, rows: rows ? out : [],
    ...(lastRow < area.r2 ? { truncated: `Showing rows ${area.r1 + 1}–${lastRow + 1} of ${area.r2 + 1}; ask for a range to read more.` } : {}),
    ...(withFormulas ? { formulas } : {}),
    charts: (s.charts || []).map((ch) => ({ id: ch.id, type: ch.horizontal ? "bar" : ch.type === "bar" ? "column" : ch.type, title: ch.title, range: ch.range })),
  };
}
// { name, rows } from an agent → the sheet shape the room takes
function plainSheet(sheet) {
  const cells = {}, styles = {};
  (Array.isArray(sheet.rows) ? sheet.rows.slice(0, 5000) : []).forEach((row, r) => (Array.isArray(row) ? row.slice(0, 200) : [row]).forEach((v, c) => {
    if (v === null || v === undefined || v === "") return;
    cells[`${r}:${c}`] = String(v);
    if (r === 0 && sheet.bold_header !== false) styles[`${r}:${c}`] = { b: true, bg: "#eef0ff" };
  }));
  return { name: String(sheet.name || "Sheet1").slice(0, 31), cells, styles, ...(sheet.bold_header !== false && sheet.rows && sheet.rows.length > 1 ? { freeze: { rows: 1, cols: 0 } } : {}) };
}
const colIndexOf = (letters) => (/^[A-Za-z]{1,2}$/.test(String(letters || "")) ? colIndex(String(letters).toUpperCase()) : -1);
const cssColor = (c) => (/^#[0-9a-f]{3,8}$/i.test(String(c)) ? String(c) : /^[a-z]{3,20}$/i.test(String(c)) ? String(c).toLowerCase() : null);

const outline = (headings) => headings.map((h) => `${"  ".repeat(h.level - 1)}- ${h.text}`).join("\n");

function section(content, heading) {
  const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  const want = norm(heading);
  const start = content.findIndex((n) => n.type === "heading" && norm((n.content || []).map((c) => c.text || "").join("")).includes(want));
  if (start < 0) return null;
  const level = content[start].attrs?.level || 1;
  let end = content.findIndex((n, i) => i > start && n.type === "heading" && (n.attrs?.level || 1) <= level);
  if (end < 0) end = content.length;
  return content.slice(start, end);
}

function paperBrief(p) {
  return {
    id: p.id, title: p.title, year: p.year || null, venue: p.venue || null,
    authors: (p.authors || []).slice(0, 6).map((a) => (typeof a === "string" ? a : a && a.name)).filter(Boolean),
    citations: p.citations ?? null, doi: p.doi || null, url: p.url || null, openAccess: Boolean(p.openAccess || p.oaUrl || p.pdfUrl),
    abstract: p.abstract ? String(p.abstract).slice(0, 700) : null,
  };
}

async function imageSource(args) {
  if (args.image_base64) {
    const mime = String(args.mime_type || "image/png").toLowerCase();
    if (!/^image\/(png|jpe?g|gif|webp|svg\+xml)$/.test(mime)) throw new ToolError("mime_type must be image/png, image/jpeg, image/gif, image/webp or image/svg+xml.");
    const data = String(args.image_base64).replace(/^data:[^,]+,/, "").replace(/\s+/g, "");
    if (data.length * 0.75 > MAX_IMAGE_BYTES) throw new ToolError("Images can be up to 2 MB.");
    return `data:${mime};base64,${data}`;
  }
  const url = String(args.image_url || "");
  if (!/^https:\/\//i.test(url)) throw new ToolError("Give image_url (https) or image_base64.");
  // Copy the image into the document so it still shows (and prints) if the link changes
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { Accept: "image/*" } });
    const type = (res.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (!res.ok || !/^image\/(png|jpe?g|gif|webp|svg\+xml)$/.test(type)) throw new ToolError(`That link didn't return an image (${res.status} ${type || "unknown type"}).`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > MAX_IMAGE_BYTES) return url;
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${type};base64,${btoa(bin)}`;
  } catch (err) {
    if (err instanceof ToolError) throw err;
    throw new ToolError("Couldn't download that image.");
  }
}

const WRITE_MODES = {
  append: "append", prepend: "prepend", replace_all: "replace",
  append_to_section: "section_append", replace_section: "section_replace", insert_after_heading: "after_heading",
};

const str = { type: "string" };
const id = (what) => ({ type: "string", description: `The ${what} id` });

export const TOOLS = [
  // ---------- you ----------
  {
    name: "get_me", title: "Who am I",
    description: "The signed-in person's Kowari profile: name, school, programme, level, interests and capstone stage. Useful context before writing for them.",
    inputSchema: { type: "object", properties: {} }, readOnly: true,
    async run(ctx) {
      const p = await loadProfile(ctx.env, ctx.user);
      return { name: ctx.user.name, email: ctx.user.email, role: p.role, school: p.school ? `${p.school.name}${p.school.country ? `, ${p.school.country}` : ""}` : null, programme: p.programme, level: p.level, graduationYear: p.graduationYear, interests: p.interests, capstoneStage: p.stage, goals: p.goals };
    },
  },

  // ---------- documents ----------
  {
    name: "list_templates", title: "Document templates",
    description: "Templates for new documents. Use the id with create_document.",
    inputSchema: { type: "object", properties: {} }, readOnly: true,
    async run() {
      return { templates: [
        { id: "blank", name: "Blank document", description: "An empty page." },
        { id: "ashesi", name: "Ashesi applied project / thesis report", description: "Ashesi University layout: two title pages, declaration, abstract, keywords, table of contents, lists of figures and tables, abbreviations, Chapter 1 (Introduction: background, problem, aim and objectives, significance, literature review, scope, contributions), Chapter 2 (Requirements), references and appendices. Chapters and sections are numbered automatically." },
        { id: "proposal", name: "Capstone proposal (any school)", description: "Title page, abstract, contents, Chapter 1 (Introduction), a method chapter, work plan and references." },
        ...Object.entries(TEX_TEMPLATES).map(([id, t]) => ({ id, name: t.name, description: t.description + " A LaTeX project: edit its files with write_latex_file and build it with compile_latex." })),
        ...Object.entries(SHEET_TEMPLATES).map(([id, t]) => ({ id, name: t.name, description: "A spreadsheet (formulas, charts, live collaboration). Create it with create_spreadsheet; read it with read_spreadsheet and edit it with write_cells, change_sheet and add_chart." })),
      ] };
    },
  },
  {
    name: "list_documents", title: "List documents",
    description: "Documents the person owns or can edit through their projects, newest first.",
    inputSchema: { type: "object", properties: { project_id: { type: "string", description: "Only documents in this project" } } }, readOnly: true,
    async run(ctx, a) {
      const data = await call(ctx, documents, "GET", { path: "/api/documents" });
      return { documents: data.documents.filter((d) => !a.project_id || d.projectId === a.project_id).map((d) => ({ id: d.id, title: d.title, template: d.template, project: d.projectTitle || null, projectId: d.projectId, role: d.role, updatedAt: new Date(d.updatedAt).toISOString(), url: docUrl(d) })) };
    },
  },
  {
    name: "create_document", title: "Create a document",
    description: "Create a document, optionally from a template (see list_templates) and in a project. Give `markdown` to write the body of a blank document, or to append after a template's content. Returns its id and link.",
    inputSchema: { type: "object", required: ["title"], properties: {
      title: str, template: { type: "string", enum: ["blank", "ashesi", "proposal", "latex-ashesi", "latex-ieee", "latex-article", ...Object.keys(SHEET_TEMPLATES)], default: "blank" }, project_id: { type: "string", description: "Put it in this project (one the person owns)" },
      markdown: { type: "string", description: "Initial content. Supports Kowari extras: 'Figure: …' / 'Table: …' captions, [[toc]], [[figures]], [[tables]], <!-- pagebreak -->. Don't number headings: Kowari numbers them." },
    } },
    async run(ctx, a) {
      const created = await call(ctx, documents, "POST", { path: "/api/documents", body: { title: a.title, template: a.template || "blank", projectId: a.project_id || undefined } });
      const { doc } = await openDocument(ctx, created.document.id);
      const state = await ensureInitialized(ctx, doc);
      if (isLatexDoc(doc)) return { id: doc.id, title: doc.title, template: doc.template, url: docUrl(doc), files: Object.keys(state.files || {}), main: state.meta && state.meta.main, note: "A LaTeX project. Use write_latex_file to edit files and compile_latex to build the PDF." };
      if (isSheet(doc.template)) return { id: doc.id, title: doc.title, template: doc.template, url: docUrl(doc), sheets: (state.sheets || []).map((s) => s.name), note: "A spreadsheet. Use write_cells, change_sheet and add_chart to edit it." };
      if (a.markdown) await room(ctx, doc.id, "/__api/apply", { edits: [{ op: "append", nodes: markdownToNodes(a.markdown) }] });
      return { id: doc.id, title: doc.title, template: doc.template, url: link(`/doc?id=${doc.id}`), outline: outline(state.headings || []) };
    },
  },
  {
    name: "read_document", title: "Read a document",
    description: "A document's content as Markdown (or one section of it), with its outline. Images embedded in the document show as ![alt](embedded-image).",
    inputSchema: { type: "object", required: ["document_id"], properties: { document_id: id("document"), section: { type: "string", description: "Only the section under this heading" }, format: { type: "string", enum: ["markdown", "json"], default: "markdown" }, file: { type: "string", description: "LaTeX projects: which file to read (default: the main file)" } } }, readOnly: true,
    async run(ctx, a) {
      const { doc, role } = await openDocument(ctx, a.document_id);
      if (isSheet(doc.template)) throw new ToolError("This is a spreadsheet: use read_spreadsheet.");
      const state = await ensureInitialized(ctx, doc);
      if (isLatexDoc(doc)) {
        const files = state.files || {};
        const main = (state.meta && state.meta.main) || "main.tex";
        const path = a.file || main;
        if (!files[path] || files[path].text === undefined) throw new ToolError(`No text file “${path}”. Files: ${Object.keys(files).join(", ")}`);
        return { id: doc.id, title: doc.title, template: doc.template, role, url: docUrl(doc), latex: true, main, files: Object.entries(files).map(([p, f]) => ({ path: p, kind: f.text !== undefined ? "text" : "image", chars: f.text !== undefined ? f.text.length : undefined })), file: path, content: files[path].text };
      }
      const content = state.content || (await room(ctx, doc.id, "/__api/content")).content;
      const part = a.section ? section(content, a.section) : content;
      if (!part) throw new ToolError(`No section called “${a.section}”. Headings:\n${outline(state.headings || [])}`);
      return { id: doc.id, title: doc.title, template: doc.template, role, words: state.words, url: link(`/doc?id=${doc.id}`), outline: outline(state.headings || []), content: a.format === "json" ? part : nodesToMarkdown(part) };
    },
  },
  {
    name: "write_document", title: "Write in a document",
    description: "Add or replace content, written as Markdown. Modes: append, prepend, replace_all, append_to_section, replace_section (keeps the heading, replaces what's under it), insert_after_heading. Section modes need `heading` (matched case-insensitively, so 'background' finds 'Background'). Everyone with the document open sees the change immediately; anything that removes text saves a version first, so it can be restored from History.",
    inputSchema: { type: "object", required: ["document_id", "markdown"], properties: {
      document_id: id("document"), markdown: { type: "string", description: "Content in Markdown, with Kowari extras: 'Figure: …' / 'Table: …' captions, [[toc]], [[figures]], [[tables]], <!-- pagebreak -->" },
      mode: { type: "string", enum: Object.keys(WRITE_MODES), default: "append" }, heading: { type: "string", description: "For section modes: the heading to write under" }, heading_level: { type: "integer", minimum: 1, maximum: 4 },
    } },
    async run(ctx, a) {
      const { doc, role } = await openDocument(ctx, a.document_id);
      if (role !== "owner" && role !== "editor") throw new ToolError("You can't edit this document.");
      if (isLatexDoc(doc)) throw new ToolError("This is a LaTeX project: use write_latex_file to edit its .tex files.");
      if (isSheet(doc.template)) throw new ToolError("This is a spreadsheet: use write_cells.");
      const op = WRITE_MODES[a.mode || "append"];
      if (!op) throw new ToolError(`mode must be one of ${Object.keys(WRITE_MODES).join(", ")}.`);
      if (op.startsWith("section") || op === "after_heading") { if (!a.heading) throw new ToolError("This mode needs `heading`."); }
      await ensureInitialized(ctx, doc);
      const nodes = markdownToNodes(a.markdown);
      if (!nodes.length && op !== "section_replace") throw new ToolError("There's nothing to write.");
      try {
        const out = await room(ctx, doc.id, "/__api/apply", { edits: [{ op, nodes, heading: a.heading, level: a.heading_level }] });
        await call(ctx, document, "PATCH", { path: `/api/documents/${doc.id}`, params: { id: doc.id }, body: {} });
        return { ok: true, words: out.words, outline: outline(out.headings), url: link(`/doc?id=${doc.id}`) };
      } catch (err) {
        if (err.headings) throw new ToolError(`${err.message} The document's headings are:\n${outline(err.headings)}`);
        throw err;
      }
    },
  },
  {
    name: "write_latex_file", title: "Write a LaTeX file",
    description: "Create or change a file in a LaTeX project (main.tex, chapters/*.tex, references.bib…). mode replace (default) writes the whole file; append adds to the end. Add an image with image_url (https PNG/JPEG/PDF) and a path like images/figure.png. Remember to \\input new chapter files from main.tex, and compile_latex to check it builds.",
    inputSchema: { type: "object", required: ["document_id", "path"], properties: { document_id: id("document"), path: { type: "string", description: "e.g. chapters/methodology.tex" }, content: str, mode: { type: "string", enum: ["replace", "append"], default: "replace" }, image_url: { type: "string" } } },
    async run(ctx, a) {
      const { doc } = await openDocument(ctx, a.document_id);
      if (!isLatexDoc(doc)) throw new ToolError("This isn't a LaTeX project: use write_document.");
      await ensureInitialized(ctx, doc);
      if (a.image_url && !/^https:\/\/\S+\.(png|jpe?g|pdf)(\?\S*)?$/i.test(a.image_url)) throw new ToolError("image_url must be an https link to a PNG, JPEG or PDF.");
      if (!a.image_url && typeof a.content !== "string") throw new ToolError("Give content (or image_url for an image).");
      await room(ctx, doc.id, "/__api/apply", { edits: [{ op: "set_file", path: a.path, text: a.content, url: a.image_url, append: a.mode === "append" }] });
      return { ok: true, url: docUrl(doc) };
    },
  },
  {
    name: "compile_latex", title: "Compile a LaTeX project",
    description: "Build a LaTeX project to PDF and report errors (file, line, message). The PDF is shown in the editor.",
    inputSchema: { type: "object", required: ["document_id"], properties: { document_id: id("document") } },
    async run(ctx, a) {
      const { doc } = await openDocument(ctx, a.document_id);
      if (!isLatexDoc(doc)) throw new ToolError("This isn't a LaTeX project.");
      const state = await ensureInitialized(ctx, doc);
      const main = (state.meta && state.meta.main) || "main.tex";
      const files = Object.entries(state.files || {}).filter(([, f]) => f.text !== undefined || f.url).map(([path, f]) => (f.text !== undefined ? { path, content: f.text } : { path, url: f.url }));
      const built = buildRequest({ files, main });
      if (built.error) throw new ToolError(built.error);
      let res;
      try { res = await fetch(COMPILE_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(built.body), signal: AbortSignal.timeout(90000) }); }
      catch { throw new ToolError("The LaTeX compiler didn't respond."); }
      if (res.ok && (res.headers.get("Content-Type") || "").includes("pdf")) {
        const bytes = (await res.arrayBuffer()).byteLength;
        return { ok: true, pdfBytes: bytes, url: docUrl(doc), note: "Compiled. Open the link to see the PDF." };
      }
      const detail = await res.json().catch(() => ({}));
      return { ok: false, errors: parseLog(detail.logs, main), url: docUrl(doc) };
    },
  },
  {
    name: "read_spreadsheet", title: "Read a spreadsheet",
    description: "A spreadsheet's sheets with their computed values (formulas are calculated, as in the editor). Each sheet comes back as rows from A1 to its last used cell; give `range` (e.g. A1:F40) to read part of one sheet, and formulas: true to see each formula next to its value. Also lists the sheets' charts.",
    inputSchema: { type: "object", required: ["document_id"], properties: { document_id: id("document"), sheet: { type: "string", description: "Only this sheet (by name)" }, range: { type: "string", description: "Only this range of the sheet, e.g. A1:F40" }, formulas: { type: "boolean", default: false } } }, readOnly: true,
    async run(ctx, a) {
      const { doc, role } = await openDocument(ctx, a.document_id);
      if (!isSheet(doc.template)) throw new ToolError("This isn't a spreadsheet: use read_document.");
      const state = await ensureInitialized(ctx, doc);
      const sheets = state.sheets || [];
      const calc = evaluateWorkbook({ sheets });
      const wanted = a.sheet ? sheets.filter((s) => s.name.toLowerCase() === String(a.sheet).toLowerCase()) : sheets;
      if (a.sheet && !wanted.length) throw new ToolError(`There's no sheet called “${a.sheet}”. Sheets: ${sheets.map((s) => s.name).join(", ")}.`);
      const rg = a.range ? parseRange(a.range) : null;
      if (a.range && !rg) throw new ToolError("range should look like A1:F40.");
      return {
        id: doc.id, title: doc.title, role, url: docUrl(doc), sheetNames: sheets.map((s) => s.name),
        sheets: wanted.map((s) => sheetTable(s, calc, rg && (!rg.sheet || rg.sheet.toLowerCase() === s.name.toLowerCase()) ? rg : null, Boolean(a.formulas))),
      };
    },
  },
  {
    name: "create_spreadsheet", title: "Create a spreadsheet",
    description: "Create a spreadsheet (optionally in a project), blank or from a template: sheet-budget (project budget with totals and a chart), sheet-survey (responses and a summary with counts and a chart), sheet-data (an experiment log with statistics), sheet-plan (a task plan with dates and status). Give `sheets` to start with your own data instead: each { name, rows } where rows is a list of rows of values; values starting with = are formulas (Excel syntax, e.g. =SUM(B2:B10)).",
    inputSchema: { type: "object", required: ["title"], properties: {
      title: str, template: { type: "string", enum: Object.keys(SHEET_TEMPLATES), default: "sheet" }, project_id: { type: "string", description: "Put it in this project (one the person owns)" },
      sheets: { type: "array", items: { type: "object", required: ["name"], properties: { name: str, rows: { type: "array", items: { type: "array" } }, bold_header: { type: "boolean", default: true } } } },
    } },
    async run(ctx, a) {
      const template = SHEET_TEMPLATES[a.template] ? a.template : "sheet";
      const created = await call(ctx, documents, "POST", { path: "/api/documents", body: { title: a.title, template, projectId: a.project_id || undefined } });
      const { doc } = await openDocument(ctx, created.document.id);
      const sheets = Array.isArray(a.sheets) && a.sheets.length ? a.sheets.slice(0, 20).map(plainSheet) : null;
      await room(ctx, doc.id, "/__api/apply", { edits: [{ op: "sheet_init", template, ...(sheets ? { sheets } : {}) }] });
      const state = await room(ctx, doc.id, "/__api/content");
      return { id: doc.id, title: doc.title, template, url: docUrl(doc), sheets: (state.sheets || []).map((s) => s.name), cells: state.cells };
    },
  },
  {
    name: "write_cells", title: "Write cells in a spreadsheet",
    description: "Write values or formulas into a sheet. Either `values` (rows of values written from `start`, default A1) or `cells` ([{ ref: \"B2\", value }]). Values starting with = are formulas in Excel syntax (=SUM(B2:B10), =VLOOKUP(…), =IF(…)); other sheets are referenced as 'Sheet name'!A1. An empty string clears a cell. Numbers, percentages (12%), currency (GH₵1,200) and dates (14/12/2026, day first) are understood. Returns the computed values of what was written. Everyone with it open sees the change at once.",
    inputSchema: { type: "object", required: ["document_id"], properties: {
      document_id: id("document"), sheet: { type: "string", description: "Sheet name (default: the first sheet)" },
      start: { type: "string", description: "Top-left cell for `values`, e.g. A1" }, values: { type: "array", items: { type: "array" }, description: "Rows of values" },
      cells: { type: "array", items: { type: "object", required: ["ref"], properties: { ref: str, value: {}, note: str } } },
    } },
    async run(ctx, a) {
      const { doc } = await openSheet(ctx, a.document_id);
      if (!a.values && !a.cells) throw new ToolError("Give `values` or `cells`.");
      const cells = (a.cells || []).map((c) => ({ ref: c.ref, input: c.value === null || c.value === undefined ? "" : String(c.value), ...(c.note !== undefined ? { note: c.note } : {}) }));
      const out = await room(ctx, doc.id, "/__api/apply", { edits: [{ op: "sheet_cells", sheet: a.sheet, start: a.start, values: a.values, cells }] });
      await touch(ctx, doc);
      // Report what the written cells now show
      const state = await room(ctx, doc.id, "/__api/content");
      const s = state.sheets.find((x) => x.name === out.results[0].sheet) || state.sheets[0];
      const calc = evaluateWorkbook({ sheets: state.sheets });
      const refs = [];
      if (a.values) {
        const at = parseA1(a.start || "A1");
        a.values.forEach((row, i) => (Array.isArray(row) ? row : [row]).forEach((_, j) => refs.push({ r: at.r + i, c: at.c + j })));
      }
      for (const c of a.cells || []) { const at = parseA1(c.ref); if (at) refs.push(at); }
      const written = refs.slice(0, 400).map(({ r, c }) => {
        const input = s.cells[`${r}:${c}`];
        const shown = shownValue(calc.value(s.id, r, c), (s.styles[`${r}:${c}`] || {}).nf);
        return input && input[0] === "=" ? { ref: a1(r, c), formula: input, value: shown } : { ref: a1(r, c), value: shown };
      });
      const errors = written.filter((w) => typeof w.value === "string" && /^#[A-Z/0!?]+/.test(w.value) && w.formula);
      return { ok: true, sheet: s.name, cells: out.results[0].cells, written, ...(errors.length ? { errors: errors.map((e) => `${e.ref} ${e.formula} → ${e.value}`) } : {}), url: docUrl(doc) };
    },
  },
  {
    name: "change_sheet", title: "Change a spreadsheet's structure",
    description: "Add, rename or delete a sheet; insert or delete rows or columns (formulas everywhere follow, as in Excel); clear a range; or format a range (bold, italic, number format such as 0.00, 0%, \"GH₵\"#,##0.00 or dd/mm/yyyy, text and fill colours, alignment, column width).",
    inputSchema: { type: "object", required: ["document_id", "action"], properties: {
      document_id: id("document"),
      action: { type: "string", enum: ["add_sheet", "rename_sheet", "delete_sheet", "insert_rows", "delete_rows", "insert_columns", "delete_columns", "clear", "format"] },
      sheet: { type: "string", description: "The sheet to change (default: the first)" }, name: { type: "string", description: "add_sheet / rename_sheet: the new name" },
      at: { type: "string", description: "Rows: a row number (5); columns: a letter (C). Inserting puts the new ones before it." }, count: { type: "integer", minimum: 1, maximum: 1000, default: 1 },
      range: { type: "string", description: "clear / format: e.g. A1:D20" },
      format: { type: "object", properties: { bold: { type: "boolean" }, italic: { type: "boolean" }, number_format: str, color: str, fill: str, align: { type: "string", enum: ["left", "center", "right"] }, wrap: { type: "boolean" }, width: { type: "integer" } } },
    } },
    async run(ctx, a) {
      const { doc } = await openSheet(ctx, a.document_id);
      let edit;
      const rows = /rows$/.test(a.action), cols = /columns$/.test(a.action);
      if (rows || cols) {
        const at = rows ? Number(a.at) - 1 : colIndexOf(a.at);
        if (!(at >= 0)) throw new ToolError(rows ? "`at` should be a row number like 5." : "`at` should be a column letter like C.");
        edit = { op: "sheet_rows", sheet: a.sheet, axis: rows ? "row" : "col", action: a.action.startsWith("delete") ? "delete" : "insert", at, count: a.count || 1 };
      } else if (a.action === "add_sheet") edit = { op: "sheet_add", name: a.name };
      else if (a.action === "rename_sheet") { if (!a.name) throw new ToolError("Give the new `name`."); edit = { op: "sheet_rename", sheet: a.sheet, name: a.name }; }
      else if (a.action === "delete_sheet") edit = { op: "sheet_delete", sheet: a.sheet };
      else if (a.action === "clear") edit = { op: "sheet_clear", sheet: a.sheet, range: a.range };
      else if (a.action === "format") {
        const f = a.format || {};
        const style = {};
        if (f.bold !== undefined) style.b = f.bold || null;
        if (f.italic !== undefined) style.i = f.italic || null;
        if (f.number_format) style.nf = String(f.number_format).slice(0, 80);
        if (f.color) style.fc = cssColor(f.color);
        if (f.fill) style.bg = cssColor(f.fill);
        if (f.align) style.ha = f.align;
        if (f.wrap !== undefined) style.wrap = f.wrap || null;
        edit = { op: "sheet_format", sheet: a.sheet, range: a.range, style, width: f.width };
      } else throw new ToolError("Unknown action.");
      const out = await room(ctx, doc.id, "/__api/apply", { edits: [edit] });
      await touch(ctx, doc);
      return { ok: true, ...out.results[0], url: docUrl(doc) };
    },
  },
  {
    name: "add_chart", title: "Add a chart to a spreadsheet",
    description: "Add a live chart to a sheet. It plots `range` (e.g. A1:C10, with the first row as series names and the first column as labels; several areas can be joined with commas, like A1:A10,D1:D10) and updates when the data changes. Types: column, bar (horizontal), line, area, pie, doughnut, scatter.",
    inputSchema: { type: "object", required: ["document_id", "range"], properties: {
      document_id: id("document"), sheet: { type: "string", description: "The sheet to put the chart on (default: the first)" },
      type: { type: "string", enum: ["column", "bar", "line", "area", "pie", "doughnut", "scatter"], default: "column" },
      range: str, title: str, series_in: { type: "string", enum: ["columns", "rows"], default: "columns" }, headers: { type: "boolean", default: true, description: "First row/column holds names" },
      stacked: { type: "boolean" }, at: { type: "string", description: "Top-left cell to place it at, e.g. F2" },
    } },
    async run(ctx, a) {
      const { doc } = await openSheet(ctx, a.document_id);
      const at = a.at ? parseA1(a.at) : null;
      if (a.at && !at) throw new ToolError("`at` should be a cell like F2.");
      const type = a.type === "bar" ? "bar" : a.type === "column" || !a.type ? "bar" : a.type;
      const chart = { type, horizontal: a.type === "bar", range: a.range, title: a.title || "", seriesIn: a.series_in === "rows" ? "rows" : "cols", headers: a.headers !== false, stacked: Boolean(a.stacked), ...(at ? { anchor: { r: at.r, c: at.c, dx: 0, dy: 0 } } : {}) };
      const out = await room(ctx, doc.id, "/__api/apply", { edits: [{ op: "sheet_chart", sheet: a.sheet, chart }] });
      await touch(ctx, doc);
      return { ok: true, chart: out.results[0].chart, url: docUrl(doc) };
    },
  },
  {
    name: "replace_text", title: "Find and replace in a document",
    description: "Replace text in a document, keeping its formatting. Replaces the first match, or every match with all: true.",
    inputSchema: { type: "object", required: ["document_id", "find", "replace"], properties: { document_id: id("document"), find: str, replace: str, all: { type: "boolean", default: false } } },
    async run(ctx, a) {
      const { doc } = await openDocument(ctx, a.document_id);
      if (isSheet(doc.template)) throw new ToolError("This is a spreadsheet: use write_cells.");
      await ensureInitialized(ctx, doc);
      const out = await room(ctx, doc.id, "/__api/apply", { edits: [{ op: "replace_text", find: a.find, replace: a.replace, all: Boolean(a.all) }] });
      return { ok: true, replaced: out.results[0].replaced };
    },
  },
  {
    name: "add_image", title: "Add an image to a document",
    description: "Insert an image (from an https link, or base64 data) with an optional numbered figure caption. It goes at the end, or at the end of the section under `heading`. The image is copied into the document so it prints and exports.",
    inputSchema: { type: "object", required: ["document_id"], properties: {
      document_id: id("document"), image_url: { type: "string", description: "https link to a PNG, JPEG, GIF, WebP or SVG" },
      image_base64: { type: "string", description: "Image data instead of a link (up to 2 MB)" }, mime_type: { type: "string", description: "With image_base64, e.g. image/png" },
      alt: { type: "string", description: "Description for screen readers" }, caption: { type: "string", description: "Figure caption; numbered automatically (Figure 1.1 …)" },
      heading: { type: "string", description: "Put it at the end of this section" },
    } },
    async run(ctx, a) {
      const { doc } = await openDocument(ctx, a.document_id);
      const src = await imageSource(a);
      await ensureInitialized(ctx, doc);
      const nodes = [{ type: "image", attrs: { src, alt: a.alt || a.caption || null, title: a.caption || null } }];
      if (a.caption) nodes.push({ type: "paragraph", attrs: { kind: "figure", textAlign: "center" }, content: [{ type: "text", text: a.caption }] });
      try {
        await room(ctx, doc.id, "/__api/apply", { edits: [{ op: a.heading ? "section_append" : "append", heading: a.heading, nodes }] });
      } catch (err) {
        if (err.headings) throw new ToolError(`${err.message} The document's headings are:\n${outline(err.headings)}`);
        throw err;
      }
      return { ok: true, embedded: src.startsWith("data:"), url: link(`/doc?id=${doc.id}`) };
    },
  },
  {
    name: "add_diagram_to_document", title: "Put a diagram in a document",
    description: "Insert one of the person's diagrams (see list_diagrams / create_diagram) as a figure with a numbered caption.",
    inputSchema: { type: "object", required: ["document_id", "diagram_id"], properties: { document_id: id("document"), diagram_id: id("diagram"), caption: { type: "string", description: "Defaults to the diagram's title" }, heading: { type: "string", description: "Put it at the end of this section" } } },
    async run(ctx, a) {
      const { doc } = await openDocument(ctx, a.document_id);
      const access = await diagramAccess(ctx.env, String(a.diagram_id || ""), ctx.user);
      if (!access) throw new ToolError("Diagram not found.");
      if (!access.diagram.svg) throw new ToolError("This diagram hasn't been drawn yet. Fix its source with update_diagram first.");
      const bytes = new TextEncoder().encode(access.diagram.svg);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const caption = a.caption || access.diagram.title;
      await ensureInitialized(ctx, doc);
      await room(ctx, doc.id, "/__api/apply", { edits: [{ op: a.heading ? "section_append" : "append", heading: a.heading, nodes: [
        { type: "image", attrs: { src: `data:image/svg+xml;base64,${btoa(bin)}`, alt: caption, title: caption } },
        { type: "paragraph", attrs: { kind: "figure", textAlign: "center" }, content: [{ type: "text", text: caption }] },
      ] }] });
      return { ok: true, url: link(`/doc?id=${doc.id}`) };
    },
  },
  {
    name: "update_document", title: "Rename or move a document",
    description: "Rename a document, or move it into (or out of, with project_id: null) one of the person's projects.",
    inputSchema: { type: "object", required: ["document_id"], properties: { document_id: id("document"), title: str, project_id: { type: ["string", "null"] } } },
    async run(ctx, a) {
      const body = {};
      if (a.title !== undefined) body.title = a.title;
      if (a.project_id !== undefined) body.projectId = a.project_id;
      await call(ctx, document, "PATCH", { path: `/api/documents/${a.document_id}`, params: { id: a.document_id }, body });
      return { ok: true };
    },
  },
  {
    name: "save_version", title: "Save a version",
    description: "Save a named version of a document that can be viewed or restored from its History.",
    inputSchema: { type: "object", required: ["document_id"], properties: { document_id: id("document"), label: str } },
    async run(ctx, a) {
      const { doc } = await openDocument(ctx, a.document_id);
      const out = await room(ctx, doc.id, "/__api/save-version", { label: a.label || "Saved by an agent" });
      return { ok: true, versionId: out.id };
    },
  },
  {
    name: "document_history", title: "Document history",
    description: "Who edited a document and when, and its saved versions.",
    inputSchema: { type: "object", required: ["document_id"], properties: { document_id: id("document") } }, readOnly: true,
    async run(ctx, a) {
      const data = await call(ctx, history, "GET", { path: `/api/documents/${a.document_id}/history`, params: { id: a.document_id } });
      return { sessions: (data.sessions || []).slice(0, 30).map((s) => ({ who: s.user_name, from: new Date(s.started_at).toISOString(), to: new Date(s.ended_at).toISOString(), edits: s.edits, note: s.note || undefined })), versions: (data.versions || []).slice(0, 30).map((v) => ({ id: v.id, label: v.label, at: new Date(v.created_at).toISOString(), words: v.words })) };
    },
  },

  // ---------- research ----------
  {
    name: "search_papers", title: "Search papers",
    description: "Search scholarly papers across arXiv, OpenAlex, Crossref, Europe PMC, Semantic Scholar, CORE and more. Returns ids to use with get_paper and save_paper.",
    inputSchema: { type: "object", required: ["query"], properties: { query: str, limit: { type: "integer", minimum: 1, maximum: 30, default: 10 } } }, readOnly: true,
    async run(ctx, a) {
      const data = await call(ctx, paperSearch, "GET", { path: "/api/papers/search", query: { q: a.query } });
      return { results: data.results.slice(0, a.limit || 10).map(paperBrief) };
    },
  },
  {
    name: "get_paper", title: "Read a paper",
    description: "A paper's details and abstract. With read_full_text, Kowari also reads its open full text (HTML, CORE, PDF or OCR'd scans) and returns the conclusion, future work and limitations.",
    inputSchema: { type: "object", required: ["paper_id"], properties: { paper_id: id("paper"), read_full_text: { type: "boolean", default: false } } }, readOnly: true,
    async run(ctx, a) {
      const data = await call(ctx, paperGet, "GET", { path: "/api/papers/paper", query: { id: a.paper_id } });
      const out = { ...paperBrief(data.paper), abstract: data.paper.abstract || null, saved: data.saved, url: link(`/paper?id=${encodeURIComponent(data.paper.id)}`) };
      if (a.read_full_text) {
        const insights = await realTools(ctx.env, { userId: ctx.user.id, purpose: "agent-read" }).readPaper(data.paper.id).catch(() => null);
        if (insights) Object.assign(out, { conclusion: insights.conclusion, futureWork: insights.futureWork, limitations: insights.limitations, fullTextSource: insights.fullTextSource });
      }
      return out;
    },
  },
  {
    name: "search_datasets", title: "Search datasets",
    description: "Search open datasets: World Bank Data360 and IMF (World Economic Outlook and IMF datasets) indicators with yearly figures by country, Ghana Open Data (Ghana Statistical Service and government sectors), Kaggle, Hugging Face, Zenodo, Dataverse, Figshare, DataCite and Data.gov.",
    inputSchema: { type: "object", required: ["query"], properties: { query: str, limit: { type: "integer", minimum: 1, maximum: 30, default: 10 } } }, readOnly: true,
    async run(ctx, a) {
      const data = await call(ctx, datasetSearch, "GET", { path: "/api/datasets/search", query: { q: a.query } });
      return { results: data.results.slice(0, a.limit || 10).map((d) => ({ id: d.id, title: d.title, source: d.sourceLabel || d.source, description: d.description ? String(d.description).slice(0, 400) : null, url: d.url || null, updated: d.updated || null, formats: d.formats || undefined })) };
    },
  },
  {
    name: "project_repo", title: "Project repository",
    description: "The GitHub repository linked to a project (if any), its recent commits, and what you can do with it as this person. Use before reading or writing code.",
    inputSchema: { type: "object", required: ["project_id"], properties: { project_id: id("project") } }, readOnly: true,
    run: gitTool(async (ctx, a) => {
      const r = await projectRepo(ctx.env, String(a.project_id || ""), ctx.user);
      if (!r) throw new ToolError("Project not found.");
      const commits = r.repo && r.readToken ? await recentCommits(r.readToken, r.repo.fullName, { limit: 5 }).catch(() => []) : [];
      return { repo: r.repo, githubConnected: Boolean(r.token), canCreateOrLink: r.canManage, canWrite: r.canWrite, recentCommits: commits.map((c) => ({ sha: c.short, message: c.message.split("\n")[0], author: c.author, at: c.at })) };
    }),
  },
  {
    name: "create_project_repo", title: "Create the project's repository",
    description: "Create a GitHub repository for a project on the person's GitHub account (private by default), with a README from the project, and link it. Only the project's owner can do this, and only once their GitHub is connected.",
    inputSchema: { type: "object", required: ["project_id"], properties: { project_id: id("project"), name: { type: "string", description: "Repository name; defaults to one made from the project title" }, private: { type: "boolean", default: true }, description: str } },
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "manage");
      if (r.repo) throw new ToolError(`This project already has a repository: ${r.repo.fullName}.`);
      const repo = await createRepo(r.token, { name: repoName(a.name || r.project.title), description: a.description ?? r.project.description, isPrivate: a.private !== false, readme: readmeFor(r.project) });
      await ctx.env.DB.prepare("INSERT INTO project_repos (project_id, repo_id, full_name, html_url, default_branch, private, created_by_kowari, linked_by, linked_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)")
        .bind(r.project.id, repo.id, repo.fullName, repo.url, repo.defaultBranch, repo.private ? 1 : 0, ctx.user.id, Date.now()).run();
      return { repo: { fullName: repo.fullName, url: repo.url, private: repo.private, defaultBranch: repo.defaultBranch } };
    }),
  },
  {
    name: "list_repo_files", title: "List repository files",
    description: "List a folder of a project's GitHub repository (folders first).",
    inputSchema: { type: "object", required: ["project_id"], properties: { project_id: id("project"), path: { type: "string", description: "Folder path; empty for the top level" }, ref: { type: "string", description: "Branch, tag or commit; defaults to the default branch" } } }, readOnly: true,
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "read");
      const path = safeRepoPath(a.path);
      if (path === null) throw new ToolError("That path isn't allowed.");
      return { repo: r.repo.fullName, path, entries: await listFolder(r.readToken, r.repo.fullName, path, a.ref || r.repo.defaultBranch) };
    }),
  },
  {
    name: "read_repo_file", title: "Read a repository file",
    description: "Read one text file from a project's GitHub repository (up to 1 MB). Returns its content and sha.",
    inputSchema: { type: "object", required: ["project_id", "path"], properties: { project_id: id("project"), path: str, ref: str } }, readOnly: true,
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "read");
      const path = safeRepoPath(a.path);
      if (!path) throw new ToolError("Give a file path.");
      return await readFile(r.readToken, r.repo.fullName, path, a.ref || r.repo.defaultBranch);
    }),
  },
  {
    name: "write_repo_files", title: "Commit files to the repository",
    description: "Create, change or delete files in a project's GitHub repository, all in ONE commit, as the person (their GitHub account). Up to 50 files. Read files first when changing them.",
    inputSchema: {
      type: "object", required: ["project_id", "files", "message"],
      properties: {
        project_id: id("project"),
        files: { type: "array", items: { type: "object", required: ["path"], properties: { path: str, content: { type: "string", description: "The whole new file" }, delete: { type: "boolean" } } } },
        message: { type: "string", description: "The commit message" },
        branch: { type: "string", description: "Defaults to the default branch" },
      },
    },
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "write");
      let files;
      try {
        files = cleanFiles(a.files);
      } catch (err) {
        throw new ToolError(err.message);
      }
      const out = await commitFiles(r.token, r.repo.fullName, { files, message: String(a.message || "").trim() || `Update ${files.length} files`, branch: a.branch || r.repo.defaultBranch });
      await ctx.env.DB.prepare("INSERT INTO project_activity (project_id, task_id, user_id, actor, kind, detail, created_at) VALUES (?, NULL, ?, ?, 'commit', ?, ?)")
        .bind(r.project.id, ctx.user.id, `${ctx.user.name} (via ${ctx.agentName || "an agent"})`, JSON.stringify({ message: out.message, files: files.length, url: out.url }), Date.now()).run().catch(() => {});
      return out;
    }),
  },
  // ---------- GitHub: CI, checks, deployments, issues, pull requests, security, administration ----------
  {
    name: "repo_ci_runs", title: "CI runs (GitHub Actions)",
    description: "Recent GitHub Actions workflow runs for a project's repository (newest first): workflow, branch, commit, status and conclusion. Filter by branch, status (queued, in_progress, completed, success, failure…) or workflow file. Also lists the repository's workflows.",
    inputSchema: { type: "object", required: ["project_id"], properties: { project_id: id("project"), branch: str, status: str, workflow: { type: "string", description: "Workflow file name (ci.yml) or id" }, limit: { type: "integer", minimum: 1, maximum: 50, default: 15 } } }, readOnly: true,
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "read");
      const [runs, flows] = await Promise.all([workflowRuns(r.readToken, r.repo.fullName, { branch: a.branch, status: a.status, workflow: a.workflow, limit: a.limit || 15 }), workflows(r.readToken, r.repo.fullName).catch(() => [])]);
      return { repo: r.repo.fullName, workflows: flows, ...runs };
    }),
  },
  {
    name: "repo_ci_run", title: "A CI run, with failure logs",
    description: "One GitHub Actions run: its jobs and steps, and for failed jobs the failing step and the end of its log (where the error usually is). Use it to find out why CI failed before fixing the code.",
    inputSchema: { type: "object", required: ["project_id", "run_id"], properties: { project_id: id("project"), run_id: { type: "integer" }, logs: { type: "boolean", default: true }, log_lines: { type: "integer", minimum: 10, maximum: 400, default: 120 } } }, readOnly: true,
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "read");
      return workflowRun(r.readToken, r.repo.fullName, a.run_id, { logs: a.logs !== false, logLines: a.log_lines || 120 });
    }),
  },
  {
    name: "repo_ci_action", title: "Re-run, cancel or start CI",
    description: "Act on GitHub Actions as the person: rerun_failed (re-run only the failed jobs of a run), rerun_all, cancel (a run in progress), or run_workflow (start a workflow that has a workflow_dispatch trigger, on a branch, with optional inputs).",
    inputSchema: { type: "object", required: ["project_id", "action"], properties: {
      project_id: id("project"), action: { type: "string", enum: ["rerun_failed", "rerun_all", "cancel", "run_workflow"] },
      run_id: { type: "integer", description: "For rerun and cancel" }, workflow: { type: "string", description: "For run_workflow: the workflow file (deploy.yml) or id" },
      ref: { type: "string", description: "For run_workflow: the branch (default: the default branch)" }, inputs: { type: "object", description: "For run_workflow: the workflow's inputs" },
    } },
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "write");
      if (a.action === "run_workflow") {
        if (!a.workflow) throw new ToolError("Give the workflow (its file name, e.g. deploy.yml).");
        await dispatchWorkflow(r.token, r.repo.fullName, a.workflow, { ref: a.ref || r.repo.defaultBranch, inputs: a.inputs });
        return { ok: true, note: "Started. It appears in repo_ci_runs within a few seconds." };
      }
      if (!a.run_id) throw new ToolError("Give the run_id.");
      if (a.action === "cancel") return cancelRun(r.token, r.repo.fullName, a.run_id);
      return rerunRun(r.token, r.repo.fullName, a.run_id, { failedOnly: a.action === "rerun_failed" });
    }),
  },
  {
    name: "repo_checks", title: "Checks on a commit or branch",
    description: "Everything that ran against a commit or branch (check runs from Actions and other apps, and commit statuses) with an overall passing / failing / pending. Defaults to the default branch.",
    inputSchema: { type: "object", required: ["project_id"], properties: { project_id: id("project"), ref: { type: "string", description: "A branch, tag or commit SHA" } } }, readOnly: true,
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "read");
      return commitChecks(r.readToken, r.repo.fullName, a.ref || r.repo.defaultBranch);
    }),
  },
  {
    name: "repo_deployments", title: "Deployments",
    description: "Recent deployments of a project's repository (environment, commit, who, state and the deployed URL).",
    inputSchema: { type: "object", required: ["project_id"], properties: { project_id: id("project"), environment: str, limit: { type: "integer", minimum: 1, maximum: 30, default: 10 } } }, readOnly: true,
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "read");
      return { deployments: await deployments(r.readToken, r.repo.fullName, { environment: a.environment, limit: a.limit || 10 }) };
    }),
  },
  {
    name: "repo_issues", title: "Repository issues",
    description: "Issues in a project's GitHub repository (not pull requests), most recently updated first. state: open (default), closed or all; filter by labels (comma-separated) or assignee. Give number to read one issue with its comments.",
    inputSchema: { type: "object", required: ["project_id"], properties: { project_id: id("project"), number: { type: "integer" }, state: { type: "string", enum: ["open", "closed", "all"], default: "open" }, labels: str, assignee: str, limit: { type: "integer", minimum: 1, maximum: 50, default: 20 } } }, readOnly: true,
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "read");
      if (a.number) return getIssue(r.readToken, r.repo.fullName, a.number);
      return { issues: await listIssues(r.readToken, r.repo.fullName, { state: a.state || "open", labels: a.labels, assignee: a.assignee, limit: a.limit || 20 }) };
    }),
  },
  {
    name: "create_repo_issue", title: "Open an issue",
    description: "Open an issue in a project's GitHub repository, as the person. Markdown body; optional labels and assignees (GitHub usernames).",
    inputSchema: { type: "object", required: ["project_id", "title"], properties: { project_id: id("project"), title: str, body: str, labels: { type: "array", items: str }, assignees: { type: "array", items: str } } },
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "write");
      return createIssue(r.token, r.repo.fullName, { title: a.title, body: a.body, labels: a.labels, assignees: a.assignees });
    }),
  },
  {
    name: "update_repo_issue", title: "Change, close or reopen an issue",
    description: "Change an issue (or pull request) title, body, labels or assignees, or close it (state: closed, with reason completed or not_planned) or reopen it (state: open).",
    inputSchema: { type: "object", required: ["project_id", "number"], properties: { project_id: id("project"), number: { type: "integer" }, title: str, body: str, state: { type: "string", enum: ["open", "closed"] }, reason: { type: "string", enum: ["completed", "not_planned", "reopened"] }, labels: { type: "array", items: str }, assignees: { type: "array", items: str } } },
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "write");
      return updateIssue(r.token, r.repo.fullName, a.number, { title: a.title, body: a.body, state: a.state, state_reason: a.reason, labels: a.labels, assignees: a.assignees });
    }),
  },
  {
    name: "comment_on_repo_issue", title: "Comment on an issue or pull request",
    description: "Add a comment (Markdown) to an issue or a pull request's conversation in a project's repository, as the person.",
    inputSchema: { type: "object", required: ["project_id", "number", "body"], properties: { project_id: id("project"), number: { type: "integer" }, body: str } },
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "write");
      return commentOn(r.token, r.repo.fullName, a.number, a.body);
    }),
  },
  {
    name: "repo_pull_requests", title: "Pull requests",
    description: "Pull requests in a project's repository (open by default). Give number to read one: its description, changed files with their diffs, reviews, whether it can merge, and its checks.",
    inputSchema: { type: "object", required: ["project_id"], properties: { project_id: id("project"), number: { type: "integer" }, state: { type: "string", enum: ["open", "closed", "all"], default: "open" }, diffs: { type: "boolean", default: true }, limit: { type: "integer", minimum: 1, maximum: 50, default: 20 } } }, readOnly: true,
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "read");
      if (a.number) return getPull(r.readToken, r.repo.fullName, a.number, { patches: a.diffs !== false });
      return { pullRequests: await listPulls(r.readToken, r.repo.fullName, { state: a.state || "open", limit: a.limit || 20 }) };
    }),
  },
  {
    name: "create_pull_request", title: "Open a pull request",
    description: "Open a pull request from a branch (head) into another (base, default: the default branch), as the person. Commit to the branch first with write_repo_files (branch: …), after create_repo_branch.",
    inputSchema: { type: "object", required: ["project_id", "title", "head"], properties: { project_id: id("project"), title: str, body: str, head: { type: "string", description: "The branch with the changes" }, base: str, draft: { type: "boolean" } } },
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "write");
      return createPull(r.token, r.repo.fullName, { title: a.title, body: a.body, head: a.head, base: a.base || r.repo.defaultBranch, draft: a.draft });
    }),
  },
  {
    name: "review_pull_request", title: "Review a pull request",
    description: "Leave a review on a pull request as the person: APPROVE, REQUEST_CHANGES (needs a body) or COMMENT.",
    inputSchema: { type: "object", required: ["project_id", "number", "event"], properties: { project_id: id("project"), number: { type: "integer" }, event: { type: "string", enum: ["APPROVE", "REQUEST_CHANGES", "COMMENT"] }, body: str } },
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "write");
      if (a.event !== "APPROVE" && !a.body) throw new ToolError("This review needs a body.");
      return reviewPull(r.token, r.repo.fullName, a.number, { event: a.event, body: a.body });
    }),
  },
  {
    name: "merge_pull_request", title: "Merge a pull request",
    description: "Merge a pull request as the person (squash by default; or merge or rebase). Check repo_pull_requests first: its checks should pass and it should be mergeable.",
    inputSchema: { type: "object", required: ["project_id", "number"], properties: { project_id: id("project"), number: { type: "integer" }, method: { type: "string", enum: ["squash", "merge", "rebase"], default: "squash" }, title: str, message: str } },
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "write");
      return mergePull(r.token, r.repo.fullName, a.number, { method: a.method || "squash", title: a.title, message: a.message });
    }),
  },
  {
    name: "create_repo_branch", title: "Create a branch",
    description: "Create a branch in a project's repository from another branch (default: the default branch). Then commit to it with write_repo_files and open a pull request.",
    inputSchema: { type: "object", required: ["project_id", "name"], properties: { project_id: id("project"), name: str, from: str } },
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "write");
      return createBranch(r.token, r.repo.fullName, { name: a.name, from: a.from || r.repo.defaultBranch });
    }),
  },
  {
    name: "repo_security_alerts", title: "Security alerts",
    description: "Open security alerts for a project's repository: code scanning findings, Dependabot (vulnerable dependencies, with the fixed version) and secret scanning (the kind of secret, never the secret). Kinds switched off for the repository say so.",
    inputSchema: { type: "object", required: ["project_id"], properties: { project_id: id("project"), limit: { type: "integer", minimum: 1, maximum: 50, default: 20 } } }, readOnly: true,
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "write"); // members only: alerts can describe weaknesses
      return securityAlerts(r.token, r.repo.fullName, { limit: a.limit || 20 });
    }),
  },
  {
    name: "repo_collaborators", title: "Repository collaborators",
    description: "Who has access to a project's repository, their role, and invitations not yet accepted.",
    inputSchema: { type: "object", required: ["project_id"], properties: { project_id: id("project") } }, readOnly: true,
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "write");
      const [people, pending] = await Promise.all([collaborators(r.token, r.repo.fullName), invitations(r.token, r.repo.fullName).catch(() => [])]);
      return { collaborators: people, pendingInvitations: pending };
    }),
  },
  {
    name: "manage_repo", title: "Repository details and collaborators",
    description: "For the project's owner: update the repository's description, website or topics, or invite a teammate as a collaborator by GitHub username (permission push by default; or pull, triage, maintain). GitHub emails them the invitation.",
    inputSchema: { type: "object", required: ["project_id", "action"], properties: {
      project_id: id("project"), action: { type: "string", enum: ["update_details", "add_collaborator"] },
      description: str, homepage: str, topics: { type: "array", items: str }, username: str, permission: { type: "string", enum: ["pull", "triage", "push", "maintain"], default: "push" },
    } },
    run: gitTool(async (ctx, a) => {
      const r = await repoFor(ctx, a.project_id, "manage");
      if (a.action === "add_collaborator") {
        if (!a.username) throw new ToolError("Give their GitHub username.");
        return addCollaborator(r.token, r.repo.fullName, a.username, a.permission || "push");
      }
      return updateRepo(r.token, r.repo.fullName, { description: a.description, homepage: a.homepage, topics: a.topics });
    }),
  },
  {
    name: "search_github", title: "Search GitHub projects",
    description: "Search public GitHub repositories: projects people have already built (apps, tools, models, datasets code). Use it to check whether an idea already exists in practice, or to find code to build on. Returns name, description, stars, language, licence and when each was last updated.",
    inputSchema: { type: "object", required: ["query"], properties: { query: { type: "string", description: "2-4 words as they'd appear in a repository name or description" }, limit: { type: "integer", minimum: 1, maximum: 10, default: 5 } } }, readOnly: true,
    async run(ctx, a) {
      try {
        const [results, allowance] = await Promise.all([searchRepos(String(a.query || "").slice(0, 120), ctx.env, { limit: a.limit || 5 }), searchAllowance(ctx.env).catch(() => null)]);
        return {
          results: results.map((r) => ({ id: r.id, url: r.url, description: r.description, stars: r.stars, language: r.language || null, license: r.license || null, topics: r.topics, updated: r.pushedAt || null })),
          // How many more searches can run this minute (signed in: 30 a minute; anonymous: 10, shared)
          github: allowance ? { signedIn: allowance.signedIn, searchesLeftThisMinute: allowance.remaining, perMinute: allowance.limit } : null,
        };
      } catch (err) {
        throw new ToolError(err.message || "GitHub didn't respond.");
      }
    },
  },
  {
    name: "get_dataset", title: "Dataset details",
    description: "Details of a dataset found with search_datasets.",
    inputSchema: { type: "object", required: ["dataset_id"], properties: { dataset_id: id("dataset") } }, readOnly: true,
    async run(ctx, a) {
      const data = await call(ctx, datasetGet, "GET", { path: "/api/datasets/dataset", query: { id: a.dataset_id } });
      const { preview, series, ...rest } = data.dataset;
      return { ...rest, url: rest.url || link(`/dataset?id=${encodeURIComponent(a.dataset_id)}`) };
    },
  },

  // ---------- library ----------
  {
    name: "list_library", title: "Library",
    description: "The person's saved papers and their collections.",
    inputSchema: { type: "object", properties: {} }, readOnly: true,
    async run(ctx) {
      const data = await call(ctx, library, "GET", { path: "/api/library" });
      return { collections: data.collections.map((c) => ({ id: c.id, name: c.name, description: c.description, papers: c.count })), papers: data.bookmarks.map((b) => ({ ...paperBrief(b.paper), abstract: undefined, collections: b.collections })) };
    },
  },
  {
    name: "save_paper", title: "Save a paper",
    description: "Save a paper to the person's library, and optionally to one of their collections.",
    inputSchema: { type: "object", required: ["paper_id"], properties: { paper_id: id("paper"), collection_id: { type: "string" } } },
    async run(ctx, a) {
      await call(ctx, bookmarks, "POST", { path: "/api/library/bookmarks", body: { id: a.paper_id } });
      if (a.collection_id) await call(ctx, collectionPapers, "POST", { path: `/api/library/collections/${a.collection_id}/papers`, params: { id: a.collection_id }, body: { id: a.paper_id } });
      return { ok: true };
    },
  },
  {
    name: "create_collection", title: "Create a collection",
    description: "A new collection in the person's library for grouping papers.",
    inputSchema: { type: "object", required: ["name"], properties: { name: str, description: str } },
    async run(ctx, a) {
      const data = await call(ctx, collections, "POST", { path: "/api/library/collections", body: { name: a.name, description: a.description } });
      return { id: data.collection.id, name: data.collection.name };
    },
  },

  // ---------- projects ----------
  {
    name: "list_projects", title: "List projects",
    description: "The person's projects and the projects they're a member of.",
    inputSchema: { type: "object", properties: {} }, readOnly: true,
    async run(ctx) {
      const data = await call(ctx, projects, "GET", { path: "/api/projects" });
      const brief = (p) => ({ id: p.id, title: p.title, stage: p.stage, description: p.description, role: p.role, owner: p.owner ? p.owner.name : undefined, url: link(`/project?id=${p.id}`) });
      return { projects: [...data.owned, ...data.shared].map(brief) };
    },
  },
  {
    name: "get_project", title: "Project details",
    description: "Everything in a project: description, track, people, documents, files, diagrams, paper collections and milestones.",
    inputSchema: { type: "object", required: ["project_id"], properties: { project_id: id("project") } }, readOnly: true,
    async run(ctx, a) {
      const data = await call(ctx, overview, "GET", { path: `/api/projects/${a.project_id}/overview`, params: { id: a.project_id } });
      const { ideaChatId, idea, ...p } = data.project;
      // The chosen idea's summary is project context; the idea chats themselves stay private
      const ideaSummary = idea ? { title: idea.title, oneLiner: idea.one_liner, problem: idea.problem, approach: idea.approach } : null;
      return { ...data, project: { ...p, idea: ideaSummary, url: link(`/project?id=${p.id}`) } };
    },
  },
  {
    name: "create_project", title: "Create a project",
    description: "A new project owned by the person.",
    inputSchema: { type: "object", required: ["title"], properties: { title: str, description: str, stage: { type: "string", enum: ["idea", "proposal", "research", "building", "writing", "submitted"] } } },
    async run(ctx, a) {
      const data = await call(ctx, projects, "POST", { path: "/api/projects", body: { title: a.title, description: a.description, stage: a.stage } });
      return { id: data.project.id, title: data.project.title, url: link(`/project?id=${data.project.id}`) };
    },
  },
  {
    name: "update_project", title: "Update a project",
    description: "Change a project's title, description or stage (owner only).",
    inputSchema: { type: "object", required: ["project_id"], properties: { project_id: id("project"), title: str, description: str, stage: { type: "string", enum: ["idea", "proposal", "research", "building", "writing", "submitted"] } } },
    async run(ctx, a) {
      await call(ctx, project, "PATCH", { path: `/api/projects/${a.project_id}`, params: { id: a.project_id }, body: { title: a.title, description: a.description, stage: a.stage } });
      return { ok: true };
    },
  },
  {
    name: "list_milestones", title: "Milestones",
    description: "A project's milestones with due dates, status and who's responsible.",
    inputSchema: { type: "object", required: ["project_id"], properties: { project_id: id("project") } }, readOnly: true,
    async run(ctx, a) {
      const data = await call(ctx, milestones, "GET", { path: "/api/milestones", query: { project: a.project_id } });
      return { milestones: data.milestones };
    },
  },
  {
    name: "create_milestone", title: "Add a milestone",
    description: "Add a milestone to a project.",
    inputSchema: { type: "object", required: ["project_id", "title"], properties: { project_id: id("project"), title: str, description: str, due_date: { type: "string", description: "YYYY-MM-DD" }, assignee_email: { type: "string", description: "Someone on the project" } } },
    async run(ctx, a) {
      const data = await call(ctx, milestones, "POST", { path: "/api/milestones", body: { projectId: a.project_id, title: a.title, description: a.description, dueDate: a.due_date, assigneeEmail: a.assignee_email } });
      return { milestone: data.milestone };
    },
  },
  {
    name: "update_milestone", title: "Update a milestone",
    description: "Change a milestone's title, description, due date, status or who's responsible.",
    inputSchema: { type: "object", required: ["milestone_id"], properties: { milestone_id: id("milestone"), title: str, description: str, due_date: { type: ["string", "null"] }, status: { type: "string", enum: ["todo", "doing", "done"] }, assignee_email: { type: ["string", "null"] } } },
    async run(ctx, a) {
      const body = {};
      if (a.title !== undefined) body.title = a.title;
      if (a.description !== undefined) body.description = a.description;
      if (a.due_date !== undefined) body.dueDate = a.due_date;
      if (a.status !== undefined) body.status = a.status;
      if (a.assignee_email !== undefined) body.assigneeEmail = a.assignee_email;
      await call(ctx, milestone, "PATCH", { path: `/api/milestones/${a.milestone_id}`, params: { id: a.milestone_id }, body });
      return { ok: true };
    },
  },

  // ---------- tasks ----------
  {
    name: "list_tasks", title: "Project tasks",
    description: "A project's tasks (status todo | doing | review | done, priority, assignee, start and due dates, milestone, labels, checklist), plus its people and milestones. Filter by status or assignee.",
    inputSchema: { type: "object", required: ["project_id"], properties: { project_id: id("project"), status: { type: "string", enum: ["todo", "doing", "review", "done"] }, assignee_email: str } }, readOnly: true,
    async run(ctx, a) {
      const data = await call(ctx, projectTasks, "GET", { path: `/api/projects/${a.project_id}/tasks`, params: { id: a.project_id } });
      const tasks = data.tasks.filter((t) => (!a.status || t.status === a.status) && (!a.assignee_email || t.assigneeEmail === a.assignee_email))
        .map(({ projectId, position, createdBy, updatedAt, ...t }) => ({ ...t, url: link(`/project?id=${a.project_id}&task=${t.id}`) }));
      return { tasks, people: data.people.map((p) => ({ name: p.name, email: p.email })), milestones: data.milestones.map((m) => ({ id: m.id, title: m.title, dueDate: m.dueDate, status: m.status })) };
    },
  },
  {
    name: "my_tasks", title: "My open tasks",
    description: "The person's open tasks across all their projects, soonest due first.",
    inputSchema: { type: "object", properties: {} }, readOnly: true,
    async run(ctx) {
      const data = await call(ctx, myTasks, "GET", { path: "/api/tasks/mine" });
      return { tasks: data.tasks.map((t) => ({ id: t.id, title: t.title, project: t.projectTitle, projectId: t.projectId, status: t.status, priority: t.priority, dueDate: t.dueDate, url: link(`/project?id=${t.projectId}&task=${t.id}`) })) };
    },
  },
  {
    name: "create_task", title: "Add a task",
    description: "Add a task to a project. Use list_tasks to find people's emails and milestone ids.",
    inputSchema: { type: "object", required: ["project_id", "title"], properties: {
      project_id: id("project"), title: str, description: str, status: { type: "string", enum: ["todo", "doing", "review", "done"] },
      priority: { type: "string", enum: ["none", "low", "medium", "high", "urgent"] }, assignee_email: str,
      start_date: { type: "string", description: "YYYY-MM-DD" }, due_date: { type: "string", description: "YYYY-MM-DD" }, milestone_id: str,
      labels: { type: "array", items: { type: "string" } }, checklist: { type: "array", items: { type: "string" }, description: "Checklist items" },
    } },
    async run(ctx, a) {
      const data = await call(ctx, projectTasks, "POST", { path: `/api/projects/${a.project_id}/tasks`, params: { id: a.project_id }, body: {
        title: a.title, description: a.description, status: a.status, priority: a.priority, assigneeEmail: a.assignee_email, startDate: a.start_date, dueDate: a.due_date,
        milestoneId: a.milestone_id, labels: a.labels, checklist: Array.isArray(a.checklist) ? a.checklist.map((text) => ({ text: String(text), done: false })) : undefined,
      } });
      return { id: data.task.id, title: data.task.title, url: link(`/project?id=${a.project_id}&task=${data.task.id}`) };
    },
  },
  {
    name: "update_task", title: "Update a task",
    description: "Change a task: move it (status), reassign, reschedule, reprioritise, rename, link a milestone, set labels, or tick checklist items (send the whole checklist).",
    inputSchema: { type: "object", required: ["task_id"], properties: {
      task_id: id("task"), title: str, description: str, status: { type: "string", enum: ["todo", "doing", "review", "done"] },
      priority: { type: "string", enum: ["none", "low", "medium", "high", "urgent"] }, assignee_email: { type: ["string", "null"] },
      start_date: { type: ["string", "null"] }, due_date: { type: ["string", "null"] }, milestone_id: { type: ["string", "null"] },
      labels: { type: "array", items: { type: "string" } },
      checklist: { type: "array", items: { type: "object", properties: { text: str, done: { type: "boolean" } }, required: ["text"] } },
    } },
    async run(ctx, a) {
      const map = { title: "title", description: "description", status: "status", priority: "priority", assignee_email: "assigneeEmail", start_date: "startDate", due_date: "dueDate", milestone_id: "milestoneId", labels: "labels", checklist: "checklist" };
      const body = {};
      for (const [k, v] of Object.entries(map)) if (a[k] !== undefined) body[v] = a[k];
      const data = await call(ctx, taskOne, "PATCH", { path: `/api/tasks/${a.task_id}`, params: { id: a.task_id }, body });
      const { position, createdBy, ...task } = data.task;
      return { task };
    },
  },
  {
    name: "comment_on_task", title: "Comment on a task",
    description: "Add a comment to a task's discussion.",
    inputSchema: { type: "object", required: ["task_id", "body"], properties: { task_id: id("task"), body: str } },
    async run(ctx, a) {
      await call(ctx, taskComments, "POST", { path: `/api/tasks/${a.task_id}/comments`, params: { id: a.task_id }, body: { body: a.body } });
      return { ok: true };
    },
  },
  {
    name: "get_task", title: "Task details",
    description: "One task with its comments and history.",
    inputSchema: { type: "object", required: ["task_id"], properties: { task_id: id("task") } }, readOnly: true,
    async run(ctx, a) {
      const data = await call(ctx, taskOne, "GET", { path: `/api/tasks/${a.task_id}`, params: { id: a.task_id } });
      return { task: data.task, comments: data.comments.map((c) => ({ by: c.name, at: new Date(c.createdAt).toISOString(), body: c.body })), history: data.activity.map((h) => ({ by: h.actor, what: h.kind, detail: h.detail, at: new Date(h.at).toISOString() })) };
    },
  },
  {
    name: "project_progress", title: "Project progress",
    description: "Where a project stands: open, overdue and upcoming work, throughput per week, workload per person and milestone progress.",
    inputSchema: { type: "object", required: ["project_id"], properties: { project_id: id("project") } }, readOnly: true,
    async run(ctx, a) {
      const d = await call(ctx, projectInsights, "GET", { path: `/api/projects/${a.project_id}/insights`, params: { id: a.project_id } });
      return { totals: d.totals, progress: Math.round(d.progress * 100) + "%", funnel: d.funnel, completedPerWeek: d.weekly, workload: d.workload.map(({ avatar, ...w }) => w), upcoming: d.upcoming, milestones: d.milestones };
    },
  },

  // ---------- project messages ----------
  {
    name: "read_project_messages", title: "Project messages",
    description: "The latest messages in a project's team conversation (newest last), with who mentioned whom and which tasks were referenced.",
    inputSchema: { type: "object", required: ["project_id"], properties: { project_id: id("project"), limit: { type: "integer", minimum: 1, maximum: 60, default: 30 } } }, readOnly: true,
    async run(ctx, a) {
      const d = await call(ctx, projectMessages, "GET", { path: `/api/projects/${a.project_id}/messages`, params: { id: a.project_id } });
      return {
        unread: d.unread, mentionsOfYou: d.mentions,
        messages: d.messages.slice(-(a.limit || 30)).map((m) => ({ id: m.id, from: m.author.name + (m.agent ? ` (via ${m.agent})` : ""), at: new Date(m.createdAt).toISOString(), text: m.deleted ? "(deleted)" : plainText(m.body), replyTo: m.replyTo ? m.replyTo.name : undefined, reactions: m.reactions.map((r) => `${r.emoji} ${r.count}`).join(" ") || undefined, mentionsYou: m.mentionsMe || undefined })),
        people: (d.people || []).map((p) => ({ name: p.name, email: p.email })),
      };
    },
  },
  {
    name: "post_project_message", title: "Message the project team",
    description: "Post a message in a project's team conversation, as the person (it's labelled as sent via you). Mention someone with @[Name](email) and link a task with #[Task title](task_id); emoji are fine.",
    inputSchema: { type: "object", required: ["project_id", "body"], properties: { project_id: id("project"), body: str, reply_to: { type: "string", description: "Message id to reply to" } } },
    async run(ctx, a) {
      const d = await call(ctx, projectMessages, "POST", { path: `/api/projects/${a.project_id}/messages`, params: { id: a.project_id }, body: { body: a.body, replyTo: a.reply_to } });
      return { id: d.message.id, url: link(`/project?id=${a.project_id}#messages`) };
    },
  },

  // ---------- diagrams ----------
  {
    name: "list_diagrams", title: "List diagrams",
    description: "The person's diagrams (flowcharts, ER, sequence, architecture…).",
    inputSchema: { type: "object", properties: {} }, readOnly: true,
    async run(ctx) {
      const data = await call(ctx, diagrams, "GET", { path: "/api/diagrams" });
      return { diagrams: data.diagrams.map((d) => ({ id: d.id, title: d.title, type: d.type, drawn: d.hasPreview, project: d.projectTitle || null, url: link(`/diagram?id=${d.id}`) })) };
    },
  },
  {
    name: "create_diagram", title: "Create a diagram",
    description: `Create a diagram from text and draw it (rendered by Kroki). Types: ${Object.keys(DIAGRAM_TYPES).join(", ")}. Mermaid is the most flexible. Returns an error message if the source doesn't render, so you can fix it with update_diagram.`,
    inputSchema: { type: "object", required: ["title", "type", "source"], properties: { title: str, type: { type: "string", enum: Object.keys(DIAGRAM_TYPES) }, source: { type: "string", description: "The diagram code" }, project_id: str } },
    async run(ctx, a) {
      const data = await call(ctx, diagrams, "POST", { path: "/api/diagrams", body: { title: a.title, type: a.type, source: a.source, projectId: a.project_id } });
      const saved = await diagramAccess(ctx.env, data.diagram.id, ctx.user);
      // Not drawn: say why, so the agent can fix the source
      const renderError = saved && saved.diagram.svg ? null : (await render(a.type, a.source)).error || "It couldn't be drawn.";
      return { id: data.diagram.id, drawn: !renderError, renderError, url: link(`/diagram?id=${data.diagram.id}`) };
    },
  },
  {
    name: "update_diagram", title: "Update a diagram",
    description: "Change a diagram's title, type or source; it's redrawn.",
    inputSchema: { type: "object", required: ["diagram_id"], properties: { diagram_id: id("diagram"), title: str, type: { type: "string", enum: Object.keys(DIAGRAM_TYPES) }, source: str } },
    async run(ctx, a) {
      const body = {};
      for (const k of ["title", "type", "source"]) if (a[k] !== undefined) body[k] = a[k];
      const data = await call(ctx, diagram, "PATCH", { path: `/api/diagrams/${a.diagram_id}`, params: { id: a.diagram_id }, body });
      return { ok: true, renderError: data.renderError || null };
    },
  },
  {
    name: "get_diagram", title: "Diagram source",
    description: "A diagram's source code and type.",
    inputSchema: { type: "object", required: ["diagram_id"], properties: { diagram_id: id("diagram") } }, readOnly: true,
    async run(ctx, a) {
      const data = await call(ctx, diagram, "GET", { path: `/api/diagrams/${a.diagram_id}`, params: { id: a.diagram_id } });
      const d = data.diagram;
      return { id: d.id, title: d.title, type: d.type, source: d.source, drawn: d.hasPreview, url: link(`/diagram?id=${d.id}`) };
    },
  },

  // ---------- files and team ----------
  {
    name: "list_files", title: "List files",
    description: "PDF and Word files the person uploaded or can open through their projects.",
    inputSchema: { type: "object", properties: {} }, readOnly: true,
    async run(ctx) {
      const data = await call(ctx, files, "GET", { path: "/api/files" });
      return { files: data.files.map((f) => ({ id: f.id, name: f.name, kind: f.kind, size: f.size, project: f.projectTitle || null, url: link(`/file?id=${f.id}`) })) };
    },
  },
  {
    name: "list_team", title: "Team",
    description: "The person's teammates and the teams they belong to.",
    inputSchema: { type: "object", properties: {} }, readOnly: true,
    async run(ctx) {
      const data = await call(ctx, team, "GET", { path: "/api/team" });
      return { teammates: data.members.map((m) => ({ name: m.name, email: m.email })), memberOf: data.memberships.map((m) => ({ owner: m.name, email: m.email })) };
    },
  },
];

export const TOOL_BY_NAME = Object.fromEntries(TOOLS.map((t) => [t.name, t]));
