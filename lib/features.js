// Feature gating. Every feature can be switched on or off:
//   1. for everyone (feature_flags: 'on' | 'off', or 'roles' to follow the presets),
//   2. for one person (user_features: allow or block), and otherwise
//   3. by role preset (role_features, falling back to DEFAULTS below).
// Admins (ADMIN_EMAILS) always have everything. The middleware enforces gates on pages and APIs
// (gateFor); the app hides what someone can't use (features in /api/auth/me).
import { isAdmin } from "./admin.js";
import { ROLES } from "./profile.js";

export { ROLES };

export const FEATURES = [
  { id: "ideas", group: "Ideas", name: "Idea Coach", description: "Talk to the coach about project ideas" },
  { id: "ideas_research", group: "Ideas", name: "Idea research", description: "Run the research agent that finds 10 ideas" },
  { id: "voice", group: "Ideas", name: "Voice input", description: "Speak instead of typing to the coach" },
  { id: "research", group: "Research", name: "Paper search", description: "Search, read and save papers" },
  { id: "datasets", group: "Research", name: "Datasets", description: "Search and preview datasets" },
  { id: "library", group: "Research", name: "Library", description: "Bookmarks and collections" },
  { id: "projects", group: "Projects", name: "Projects", description: "Create and open projects and milestones" },
  { id: "tasks", group: "Projects", name: "Tasks", description: "Board, list, timeline and calendar" },
  { id: "messages", group: "Projects", name: "Messages", description: "Project team conversations" },
  { id: "notes", group: "Projects", name: "Notes", description: "Notes, whiteboards and sticky notes" },
  { id: "team", group: "Projects", name: "Team invites", description: "Invite teammates and supervisors" },
  { id: "github", group: "Projects", name: "GitHub repositories", description: "Connect GitHub; create, read and commit to a project's repository" },
  { id: "reviews", group: "Projects", name: "Give reviews", description: "Review documents with verdicts and tags (supervisors)" },
  { id: "documents", group: "Writing", name: "Documents", description: "The collaborative rich-text editor and templates" },
  { id: "latex", group: "Writing", name: "LaTeX", description: "The LaTeX editor and PDF compiles" },
  { id: "sheets", group: "Writing", name: "Spreadsheets", description: "The collaborative spreadsheet editor: formulas, charts, Excel import and export" },
  { id: "files", group: "Writing", name: "Files", description: "Upload and annotate PDF and Word files" },
  { id: "diagrams", group: "Writing", name: "Diagrams", description: "Resources: diagrams with Kroki" },
  { id: "agents", group: "Agents", name: "Agents (MCP)", description: "Connect Claude, ChatGPT and other agents" },
];
export const FEATURE_IDS = FEATURES.map((f) => f.id);

const ALL = Object.fromEntries(FEATURE_IDS.map((f) => [f, true]));
// Sensible starting presets: students get everything but reviewing; supervisors review and follow projects
export const DEFAULTS = {
  student: { ...ALL, reviews: false },
  postgraduate: { ...ALL, reviews: false },
  supervisor: { ...ALL, ideas: false, ideas_research: false, voice: false, reviews: true },
  researcher: { ...ALL, reviews: false },
  other: { ...ALL, reviews: false },
};

// Presets and global switches change rarely: keep them for a short while per isolate
let cache = null;
let cachedAt = 0;
export function clearFeatureCache() { cache = null; }

async function settings(env) {
  if (cache && Date.now() - cachedAt < 20000) return cache;
  const [presets, flags] = await Promise.all([
    env.DB.prepare("SELECT role, feature, enabled FROM role_features").all(),
    env.DB.prepare("SELECT feature, state FROM feature_flags").all(),
  ]);
  const roles = {};
  for (const role of ROLES) roles[role] = { ...DEFAULTS[role] };
  for (const r of presets.results) if (roles[r.role] && FEATURE_IDS.includes(r.feature)) roles[r.role][r.feature] = Boolean(r.enabled);
  const global = Object.fromEntries(FEATURE_IDS.map((f) => [f, "roles"]));
  for (const f of flags.results) if (FEATURE_IDS.includes(f.feature)) global[f.feature] = f.state;
  cache = { roles, global };
  cachedAt = Date.now();
  return cache;
}

export async function rolePresets(env) {
  return settings(env);
}

// Effective features for a person, with where each answer came from
export async function featuresFor(env, user, { explain = false } = {}) {
  const s = await settings(env);
  const row = await env.DB.prepare("SELECT role FROM user_profiles WHERE user_id = ?").bind(user.id).first();
  const role = row && ROLES.includes(row.role) ? row.role : "student";
  const { results: overrides } = await env.DB.prepare("SELECT feature, enabled FROM user_features WHERE user_id = ?").bind(user.id).all();
  const personal = Object.fromEntries(overrides.filter((o) => FEATURE_IDS.includes(o.feature)).map((o) => [o.feature, Boolean(o.enabled)]));
  const admin = isAdmin(env, user);
  const out = {};
  const why = {};
  for (const f of FEATURE_IDS) {
    if (admin) { out[f] = true; why[f] = "admin"; continue; }
    if (s.global[f] === "off") { out[f] = false; why[f] = "off for everyone"; continue; }
    if (f in personal) { out[f] = personal[f]; why[f] = personal[f] ? "allowed for this person" : "blocked for this person"; continue; }
    if (s.global[f] === "on") { out[f] = true; why[f] = "on for everyone"; continue; }
    out[f] = s.roles[role][f] !== false;
    why[f] = `${role} preset`;
  }
  return explain ? { role, features: out, why, overrides: personal } : out;
}

// Which feature guards a page or an API path (null: always available)
const GATES = [
  [/^\/api\/ideas\/[^/]+\/research/, "ideas_research"],
  [/^\/(api\/)?ideas\b/, "ideas"],
  [/^\/api\/voice\b/, "voice"],
  [/^\/(api\/papers\b|research\b|paper\b|reader\b)/, "research"],
  [/^\/(api\/datasets\b|datasets?\b)/, "datasets"],
  [/^\/(api\/library\b|library\b)/, "library"],
  [/^\/api\/projects\/[^/]+\/(tasks|insights)\b|^\/api\/tasks\b/, "tasks"],
  [/^\/api\/projects\/[^/]+\/messages\b|^\/api\/messages\b/, "messages"],
  [/^\/api\/projects\/[^/]+\/notes\b|^\/api\/notes\b/, "notes"],
  [/^\/api\/(documents\/[^/]+\/)?reviews\b|^\/api\/review-tags\b/, null],
  [/^\/api\/team\/invites\b/, "team"],
  [/^\/api\/github\b|^\/api\/projects\/[^/]+\/repo\b/, "github"],
  [/^\/(api\/projects\b|api\/milestones\b|projects?\b|milestones\b)/, "projects"],
  [/^\/api\/documents\/[^/]+\/compile\b|^\/tex\b/, "latex"],
  [/^\/sheet\b/, "sheets"],
  [/^\/(api\/documents\b|documents\b|doc\b|doc-print\b)/, "documents"],
  [/^\/(api\/files\b|file\b)/, "files"],
  [/^\/(api\/diagrams\b|resources\b|diagram\b)/, "diagrams"],
  [/^\/(mcp\b|agents\b|api\/account\/agents\b)/, "agents"],
];
export function gateFor(path) {
  const p = path.replace(/\.html$/, "");
  for (const [re, feature] of GATES) if (re.test(p)) return feature;
  return null;
}

export const FEATURE_NAMES = Object.fromEntries(FEATURES.map((f) => [f.id, f.name]));
