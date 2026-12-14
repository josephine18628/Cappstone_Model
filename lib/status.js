// Admin → Status: a live check of everything Kowari depends on. Each check makes a real, harmless request
// (a tiny search, a one-line compile, a five-token AI reply) so "ok" means the thing actually works from
// where Kowari runs, not just that a setting exists. Nothing is sent to users and nothing is saved, apart
// from the AI usage rows the test prompts record.
//   runChecks(env, { origin, only }) -> { checkedAt, ms, summary, checks: [{ id, group, name, state, detail, ms, optional }] }
// state: "ok" | "warn" (works, but limited or degraded) | "fail" | "off" (optional and not set up)
import { SOURCES as PAPER_SOURCES } from "./papers/index.js";
import { byDoi } from "./papers/unpaywall.js";
import { DATASET_SOURCES } from "./datasets/sources.js";
import { datasetSeries, parseDatasetId } from "./datasets/index.js";
import ghanaCatalog from "./datasets/ghana-catalog.js";
import { searchRepos, hasGitHubToken, searchAllowance, githubSettingNames } from "./github.js";
import { chat, MODELS } from "./ai.js";
import { COMPILE_URL } from "./latex.js";
import { evaluateWorkbook } from "./sheets/server.js";
import { toRoom } from "./documents.js";
import { SECRETS, secretSources, describeSecret } from "./secrets.js";
import { appConfig, appMissing } from "./github-app.js";
import { encrypt, decrypt } from "./crypto.js";

// How each secret reached Kowari, in words
const SOURCE_WORDS = {
  text: "Set",
  renamed: (savedAs) => `Set (saved as ${savedAs}; Kowari reads it under either name)`,
  store: "Set, from the Secrets Store",
  empty: "Saved, but the value is empty: save it again with the value",
  "store-empty": "A Secrets Store binding, but it returned no value",
  other: "Saved, but not as text: save it again as an encrypted secret",
  missing: "Not set",
};

const TIMEOUT = 20000;
const result = (state, detail, extra = {}) => ({ state, detail, ...extra });
const ok = (detail, extra) => result("ok", detail, extra);
const warn = (detail, extra) => result("warn", detail, extra);
const fail = (detail, extra) => result("fail", detail, extra);
const off = (detail, extra) => result("off", detail, extra);

// A failed check's message, in plain words
function why(err) {
  if (!err) return "Unknown error";
  if (err.name === "TimeoutError" || /timed? ?out/i.test(err.message)) return "Didn't answer in time";
  if (err.status === 429) return "Busy: too many requests right now (rate limited)";
  if (err.status === 401 || err.status === 403) return `Refused (HTTP ${err.status})`;
  if (err.status) return `HTTP ${err.status}`;
  return String(err.message || err).slice(0, 200);
}

// ---------- the checks ----------
// group, name, optional (fine to be "off"), run(env, ctx)
export const CHECKS = [
  // Platform
  { id: "d1", group: "Platform", name: "Database (D1)", async run(env) {
    const row = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM documents) AS documents").first();
    return ok(`${row.users} people, ${row.documents} documents`);
  } },
  { id: "r2", group: "Platform", name: "File storage (R2)", async run(env) {
    if (!env.FILES) return fail("The FILES bucket isn't bound");
    const list = await env.FILES.list({ limit: 1 });
    return ok(list.objects.length ? "Reachable; files are stored" : "Reachable; no files yet");
  } },
  { id: "collab", group: "Platform", name: "Live editing (collab worker)", async run(env, ctx) {
    if (!env.DOCS) return fail("The DOCS binding to kowari-collab is missing");
    const res = await toRoom(env, new Request(`${ctx.origin}/status`), "kowari-status-check", { id: "status-check", name: "Status check" }, "/__api/history");
    if (!res.ok) return fail(`The collab worker answered HTTP ${res.status}`);
    await res.json();
    return ok("Document rooms open and answer");
  } },
  { id: "mailer", group: "Platform", name: "Email (kowari-mailer)", async run(env) {
    if (!env.MAILER) return fail("The MAILER binding is missing: invites and form emails can't be sent");
    const res = await env.MAILER.fetch("https://mailer.internal/health");
    if (res.status === 405) return warn("The mailer answers, but it's an older version without a health check (redeploy mailer/)");
    const body = await res.json().catch(() => ({}));
    return body.ok ? ok(`Ready to send from ${body.from}`) : fail("The mailer's email binding isn't set up");
  } },
  { id: "turnstile", group: "Platform", name: "Bot protection (Turnstile)", async run(env) {
    if (!env.TURNSTILE_SECRET) return fail("TURNSTILE_SECRET isn't set: sign-up and log-in checks can't pass");
    // A deliberately invalid token: Cloudflare says whether the secret itself is valid
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: "kowari-status-check" }), signal: AbortSignal.timeout(8000),
    });
    const body = await res.json();
    const codes = body["error-codes"] || [];
    if (codes.includes("invalid-input-secret")) return fail("Cloudflare doesn't recognise the secret key");
    return ok("Secret key accepted by Cloudflare");
  } },

  // AI
  ...Object.entries({ fast: "Fast model (coach, planner)", deep: "Deep model (idea writer)", fallback: "Fallback model (OCR, back-up)" }).map(([key, name]) => ({
    id: `ai-${key}`, group: "AI (Workers AI)", name, async run(env, ctx) {
      if (!env.AI) return fail("The AI binding is missing");
      const out = await chat(env, { model: MODELS[key], messages: [{ role: "user", content: "Reply with the single word OK." }], maxTokens: 400, temperature: 0, meta: { purpose: "status", userId: ctx.userId || null } });
      const text = String(out.text || "").trim();
      return text ? ok(`${MODELS[key].split("/").pop()} answered: “${text.slice(0, 40)}”`) : warn(`${MODELS[key].split("/").pop()} answered with no text`);
    },
  })),

  // GitHub
  { id: "github-token", group: "GitHub", name: "GitHub token", async run(env) {
    if (!hasGitHubToken(env)) {
      const names = githubSettingNames(env);
      return warn(`GITHUB_TOKEN isn't set${names.length ? ` (found ${names.join(", ")}, but it's empty or not text: save it again as an encrypted secret)` : ""}: 10 anonymous searches a minute, shared; ideas skip the per-idea check`);
    }
    const a = await searchAllowance(env);
    if (a.tokenRejected) return fail("GitHub rejected the token (expired or revoked): make a new one");
    if (!a.signedIn) return warn(`Token accepted, but the search limit is only ${a.limit} a minute`);
    return ok(`Token accepted: ${a.remaining} of ${a.limit} searches left this minute`);
  } },
  { id: "github-app", group: "GitHub", name: "GitHub connection (Kowari app)", optional: true, async run(env) {
    const missing = appMissing(env);
    if (missing.length === 4) return off("Not set up: projects can't connect a GitHub repository yet");
    if (missing.length) return fail(`Partly set up: missing ${missing.join(", ")}`);
    const c = appConfig(env);
    // The app exists on GitHub
    const page = await fetch(`https://github.com/apps/${encodeURIComponent(c.slug)}`, { redirect: "manual", signal: AbortSignal.timeout(8000) });
    if (page.status === 404) return fail(`No GitHub App called “${c.slug}” (check GITHUB_APP_SLUG)`);
    // The client ID and secret are accepted: a made-up sign-in code gets "bad code", not "bad credentials"
    const res = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ client_id: c.clientId, client_secret: c.clientSecret, code: "kowari-status-check" }),
    });
    const body = await res.json().catch(() => ({}));
    if (body.error === "incorrect_client_credentials") return fail("GitHub doesn't accept the client ID and secret together");
    // Tokens can be stored: encrypt and decrypt a test value
    if ((await decrypt(env, await encrypt(env, "kowari"))) !== "kowari") return fail("KOWARI_SECRET_KEY can't encrypt and decrypt");
    const people = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM github_accounts) AS accounts, (SELECT COUNT(*) FROM project_repos) AS repos").first().catch(() => null);
    return ok(`App “${c.slug}” ready; credentials accepted${people ? `; ${people.accounts} connected account${people.accounts === 1 ? "" : "s"}, ${people.repos} project repositor${people.repos === 1 ? "y" : "ies"}` : ""}`);
  } },
  { id: "github-search", group: "GitHub", name: "Repository search", async run(env) {
    const repos = await searchRepos("speech recognition", env, { limit: 1 });
    return repos.length ? ok(`Found ${repos[0].id}`) : warn("Answered, but found nothing for a common query");
  } },

  // Settings: every secret Kowari reads (never its value)
  ...SECRETS.map((s) => ({
    id: `secret-${s.name.toLowerCase()}`, group: "Settings (secrets)", name: s.name, optional: !s.required, async run(env) {
      const live = await describeSecret(env, s.name);
      const alias = live.found === "missing" ? (await Promise.all((s.aliases || []).map((a) => describeSecret(env, a)))).find((d) => d.found !== "missing") : null;
      const info = secretSources[s.name] || { source: (alias || live).found, savedAs: alias ? alias.name : live.savedAs };
      const source = info.source === "text" && (alias || live).found !== "missing" ? (info.savedAs ? "renamed" : "text") : info.source;
      const words = typeof SOURCE_WORDS[source] === "function" ? SOURCE_WORDS[source](info.savedAs) : SOURCE_WORDS[source] || source;
      const detail = `${words}. ${s.purpose}.`;
      if (["text", "renamed", "store"].includes(source)) return ok(detail);
      if (source === "missing") return s.required ? fail(detail) : off(detail);
      return fail(detail);
    },
  })),

  // Research sources
  ...Object.entries(PAPER_SOURCES).map(([key, s]) => ({
    id: `papers-${key}`, group: "Research papers", name: s.label, optional: key === "core", async run(env) {
      if (key === "core" && !env.CORE_API) return off("Needs a free CORE API key (CORE_API): CORE full texts are skipped");
      const found = await s.search("machine learning education", 1, env);
      const note = key === "semanticscholar" && !env.S2_API_KEY && !env.SEMANTIC_SCHOLAR_API ? " (shared anonymous limit; a free key makes it steadier)" : key === "openalex" && !env.OPENALEX_API_KEY && !env.OPENALEX_API ? " (polite pool)" : "";
      return found.length ? ok(`Search works${note}`) : warn(`Answered, but found nothing${note}`);
    },
  })),
  { id: "papers-unpaywall", group: "Research papers", name: "Unpaywall (open PDFs)", async run() {
    const found = await byDoi("10.1038/nature12373");
    return found ? ok("DOI lookups work") : warn("Answered, but found nothing for a known DOI");
  } },

  // Datasets
  ...Object.entries(DATASET_SOURCES).map(([key, s]) => ({
    id: `datasets-${key}`, group: "Datasets", name: s.label, optional: key === "kaggle", async run(env) {
      if (key === "kaggle" && !(env.KAGGLE_USERNAME && env.KAGGLE_KEY)) {
        const found = await s.search("population", 1, env).catch(() => null);
        return found && found.length ? ok("Search works without a key") : off("Needs KAGGLE_USERNAME and KAGGLE_KEY");
      }
      const found = await s.search(key === "ghana" ? "road accidents" : "population", 1, env);
      return found.length ? ok(key === "ghana" ? `Saved catalogue: ${ghanaCatalog.length} datasets, ${ghanaCatalog.filter((d) => d.preview).length} with charts` : "Search works") : warn("Answered, but found nothing");
    },
  })),
  { id: "datasets-imf-series", group: "Datasets", name: "IMF yearly figures (charts, idea cards)", async run(env) {
    const points = await datasetSeries(parseDatasetId("imf:WEO/NGDP_RPCH"), "GHA");
    const last = points[points.length - 1];
    return last ? ok(`Ghana GDP growth ${last[0]}: ${last[1].toFixed(1)}%`) : fail("No figures came back for Ghana");
  } },
  { id: "datasets-ghana-charts", group: "Datasets", name: "Ghana charts (static tables)", async run(env, ctx) {
    const d = ghanaCatalog.find((x) => x.preview);
    if (!d) return fail("No saved tables: run node scripts/ghana-catalog.mjs");
    const res = await fetch(`${ctx.origin}/data/ghana/${d.key}.json`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return fail(`/data/ghana/${d.key}.json answered HTTP ${res.status}`);
    const data = await res.json();
    return ok(`Served: ${data.tables.length} table${data.tables.length === 1 ? "" : "s"} for “${d.title}”`);
  } },

  // Writing tools
  { id: "latex", group: "Writing tools", name: "LaTeX compiler (LaTeX-on-HTTP)", async run() {
    const res = await fetch(COMPILE_URL, {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(TIMEOUT),
      body: JSON.stringify({ compiler: "pdflatex", resources: [{ main: true, path: "main.tex", content: "\\documentclass{article}\\begin{document}Kowari status check.\\end{document}" }] }),
    });
    const type = res.headers.get("content-type") || "";
    await res.arrayBuffer();
    return res.ok && type.includes("pdf") ? ok("Compiled a test document to PDF") : fail(`The compiler answered HTTP ${res.status}`);
  } },
  { id: "sheets", group: "Writing tools", name: "Spreadsheet formulas", async run() {
    // The same engine agents read spreadsheets with (the editor runs it in the browser)
    const calc = evaluateWorkbook({ sheets: [{ id: "a", name: "Check", cells: { "0:0": "4500", "1:0": "350.5", "2:0": "=SUM(A1:A2)", "3:0": '=XLOOKUP(350.5,A1:A2,A1:A2)', "4:0": "=SORT(A1:A2,1,-1)" } }] });
    const got = [calc.value("a", 2, 0), calc.value("a", 3, 0), calc.value("a", 4, 0), calc.value("a", 5, 0)];
    return JSON.stringify(got) === JSON.stringify([4850.5, 350.5, 4500, 350.5]) ? ok("SUM, XLOOKUP and a spilled SORT computed correctly") : fail(`Unexpected results: ${JSON.stringify(got)}`);
  } },
  { id: "kroki", group: "Writing tools", name: "Diagrams (Kroki)", async run() {
    const res = await fetch("https://kroki.io/graphviz/svg", { method: "POST", headers: { "Content-Type": "text/plain" }, body: `digraph { status -> ok /* ${Date.now()} */ }`, signal: AbortSignal.timeout(10000) });
    const text = await res.text();
    return res.ok && text.includes("<svg") ? ok("Rendered a test diagram") : fail(`Kroki answered HTTP ${res.status}`);
  } },
  { id: "dicebear", group: "Writing tools", name: "Profile pictures (DiceBear)", async run() {
    const res = await fetch("https://api.dicebear.com/9.x/notionists/svg?seed=kowari-status", { signal: AbortSignal.timeout(8000) });
    const text = await res.text();
    return res.ok && text.includes("<svg") ? ok("Pictures are generated") : fail(`DiceBear answered HTTP ${res.status}`);
  } },
];

// Advice for a source that's rate limiting Kowari
const KEY_ADVICE = {
  "papers-semanticscholar": "A free Semantic Scholar API key (S2_API_KEY) gives Kowari its own limit.",
  "papers-openalex": "An OpenAlex API key (OPENALEX_API_KEY) gives Kowari its own limit.",
  "github-search": "Set GITHUB_TOKEN for 30 searches a minute.",
};

export async function runChecks(env, { origin, only, userId, timeoutMs = TIMEOUT + 2000 } = {}) {
  const started = Date.now();
  const list = only ? CHECKS.filter((c) => only.includes(c.id)) : CHECKS;
  const checks = await Promise.all(list.map(async (c) => {
    const t0 = Date.now();
    let out;
    try {
      let timer;
      out = await Promise.race([
        c.run(env, { origin, userId }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error("timed out"), { name: "TimeoutError" })), timeoutMs); }),
      ]).finally(() => clearTimeout(timer));
    } catch (err) {
      // Rate limited means working but busy: the research skips that source until it frees up
      const keyed = (c.id === "papers-semanticscholar" && (env.SEMANTIC_SCHOLAR_API || env.S2_API_KEY)) || (c.id === "papers-openalex" && (env.OPENALEX_API || env.OPENALEX_API_KEY));
      const advice = keyed ? " Kowari's key is set, so this is the source's per-key limit (Semantic Scholar keys allow about 1 request a second); research spreads its calls out." : KEY_ADVICE[c.id] ? ` ${KEY_ADVICE[c.id]}` : "";
      out = err.status === 429 ? warn(`${why(err)}. Searches skip it until it frees up.${advice}`) : fail(why(err));
    }
    return { id: c.id, group: c.group, name: c.name, optional: Boolean(c.optional), ms: Date.now() - t0, ...out };
  }));
  const summary = { ok: 0, warn: 0, fail: 0, off: 0 };
  for (const c of checks) summary[c.state]++;
  return { checkedAt: Date.now(), ms: Date.now() - started, summary, checks };
}
