// GitHub repository search (REST API, https://docs.github.com/en/rest/search/search). Projects people have
// already built: prior art for ideas, code to build on. Uses the GITHUB_TOKEN secret when it's set (a
// fine-grained token with no permissions: 30 searches a minute for Kowari alone); without it, GitHub allows
// 10 searches a minute per IP address, shared with everyone else on Cloudflare's addresses.
import { cachedFetch } from "./papers/util.js";

const API = "https://api.github.com";
const VERSION = "2026-03-10";

export class GitHubError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// The token, whatever the capitalisation it was saved with (GITHUB_TOKEN, GitHub_TOKEN, github_token…):
// environment names are case-sensitive, and dashboards often show them in capitals.
export function githubToken(env) {
  if (!env) return "";
  if (env.GITHUB_TOKEN) return env.GITHUB_TOKEN;
  const key = Object.keys(env).find((k) => k.toUpperCase() === "GITHUB_TOKEN" && typeof env[k] === "string" && env[k]);
  return key ? env[key] : "";
}
// Names (never values) of settings that look like a GitHub token, for the status page
export const githubSettingNames = (env) => Object.keys(env || {}).filter((k) => /git ?hub/i.test(k));
export const hasGitHubToken = (env) => Boolean(githubToken(env));

function headers(env) {
  const token = githubToken(env);
  return {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": VERSION,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

// Plain keywords: GitHub ANDs every word, so long queries find nothing. Qualifiers are added here.
export function cleanQuery(q, maxWords = 6) {
  return String(q || "")
    .replace(/["'`:()<>{}\[\]]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !/^(and|or|not|the|a|an|for|of|in|on|with|to|using|based|system|app|application)$/i.test(w))
    .slice(0, maxWords)
    .join(" ");
}

function repo(r) {
  return {
    id: r.full_name,
    name: r.name,
    owner: r.owner?.login || "",
    url: r.html_url,
    description: String(r.description || "").slice(0, 300),
    stars: r.stargazers_count || 0,
    forks: r.forks_count || 0,
    language: r.language || "",
    topics: (r.topics || []).slice(0, 6),
    foundBy: "",
    license: r.license?.spdx_id && r.license.spdx_id !== "NOASSERTION" ? r.license.spdx_id : "",
    homepage: r.homepage || "",
    pushedAt: r.pushed_at || "",
    createdAt: r.created_at || "",
  };
}

// GitHub's matching is loose ("twi" finds Twilio and TwinNet). Keep repos where every query word is a whole
// word (short words) or starts a word (longer ones, so "detection" still finds "detector") in the name,
// description or topics.
// camelCase words split ("twiASR" → "twi ASR", "GhanaNLP" → "Ghana NLP"), acronyms don't ("TWiC" stays one word)
const wordsOf = (s) => ` ${String(s || "").replace(/([a-z]{2})([A-Z])/g, "$1 $2").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
// Names can mislead ("SRM-Twi-Speech-Recognition-Model" described as "Waveform implementation in path finding"),
// so at least half the words must also be in the description or topics.
export function relevant(r, q) {
  const all = wordsOf(`${r.name} ${r.description} ${(r.topics || []).join(" ")}`);
  const described = wordsOf(`${r.description} ${(r.topics || []).join(" ")}`);
  const words = q.toLowerCase().split(/\s+/).map((w) => wordsOf(w).trim()).filter(Boolean);
  const has = (text, word) => (word.length <= 4 ? text.includes(` ${word} `) : text.includes(` ${word.slice(0, Math.max(5, word.length - 3))}`));
  return words.every((w) => has(all, w)) && words.filter((w) => has(described, w)).length >= Math.ceil(words.length / 2);
}

async function query(q, env, limit) {
  const full = `${q} in:name,description,topics fork:false archived:false`;
  let res;
  try {
    res = await cachedFetch(`${API}/search/repositories?q=${encodeURIComponent(full)}&per_page=${Math.min(50, limit * 4)}`, {
      ttl: 21600, timeout: 8000, accept: "application/vnd.github+json", headers: headers(env),
    });
  } catch (err) {
    if (err.status === 403 || err.status === 429) throw new GitHubError(429, "GitHub's search limit was reached. Try again in a minute.");
    if (err.status === 422) return [];
    throw new GitHubError(err.status || 502, "GitHub didn't respond.");
  }
  const data = await res.json();
  // Thin entries (a few words, no stars, no topics: a template or a placeholder) aren't worth a student's time
  const substantial = (r) => r.description.length >= 30 || r.stars >= 3 || r.topics.length > 0;
  return (data.items || []).filter((r) => !r.private && r.description).map((x) => ({ ...repo(x), foundBy: q })).filter((r) => relevant(r, q) && substantial(r)).slice(0, limit);
}

// Kowari's GitHub search allowance right now: signed in (the token works) and searches left this minute.
// Reading it doesn't use up a search.
export async function searchAllowance(env) {
  const res = await fetch(`${API}/rate_limit`, { headers: { ...headers(env), "User-Agent": "Kowari/1.0" }, signal: AbortSignal.timeout(6000) });
  if (res.status === 401) return { signedIn: false, tokenRejected: true, limit: 0, remaining: 0 };
  if (!res.ok) throw new GitHubError(res.status, "GitHub didn't respond.");
  const search = (await res.json()).resources?.search || {};
  return { signedIn: hasGitHubToken(env) && (search.limit || 0) >= 30, limit: search.limit || 0, remaining: search.remaining ?? 0 };
}

// Words that say how something is built, not what it's about. Shortening a query drops these first: searching
// "offline android mobile" (left from "offline android mobile money sms inventory") finds map apps.
const GENERIC = new Set(["offline", "online", "android", "ios", "mobile", "web", "webapp", "app", "apps", "application", "tool", "tools", "system", "platform", "software", "simple", "smart", "digital", "open", "source", "project", "solution", "service", "dashboard", "bot", "api", "ai", "ml"]);

export function queryTries(q) {
  const words = cleanQuery(q, 8).split(" ").filter(Boolean);
  const specific = words.filter((w) => !GENERIC.has(w.toLowerCase()));
  const tries = [words.slice(0, 6)];
  if (specific.length >= 2 && specific.length < words.length) tries.push(specific.slice(0, 5));
  if (specific.length > 3) tries.push(specific.slice(0, 3));
  if (specific.length > 2) tries.push(specific.slice(0, 2));
  // A query of generic words only is never worth running on its own
  return tries.map((t) => t.join(" ")).filter((t, i, a) => t && a.indexOf(t) === i && t.split(" ").some((w) => !GENERIC.has(w.toLowerCase())));
}

// Best matches first. Nothing for the full query: try it without generic words, then its most specific words.
export async function searchRepos(q, env, { limit = 5 } = {}) {
  for (const t of queryTries(q)) {
    const found = await query(t, env, limit);
    if (found.length) return found;
  }
  return [];
}
