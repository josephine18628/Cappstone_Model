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

export const hasGitHubToken = (env) => Boolean(env && env.GITHUB_TOKEN);

function headers(env) {
  return {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": VERSION,
    ...(hasGitHubToken(env) ? { Authorization: `Bearer ${env.GITHUB_TOKEN}` } : {}),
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
    license: r.license?.spdx_id && r.license.spdx_id !== "NOASSERTION" ? r.license.spdx_id : "",
    homepage: r.homepage || "",
    pushedAt: r.pushed_at || "",
    createdAt: r.created_at || "",
  };
}

// GitHub's matching is loose ("twi" finds Twilio and TwinNet). Keep repos where every query word is a whole
// word (short words) or starts a word (longer ones, so "detection" still finds "detector") in the name,
// description or topics.
const wordsOf = (s) => ` ${String(s || "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
export function relevant(r, q) {
  const text = wordsOf(`${r.name} ${r.description} ${r.topics.join(" ")}`);
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => {
    const word = wordsOf(w).trim();
    if (!word) return true;
    return word.length <= 4 ? text.includes(` ${word} `) : text.includes(` ${word.slice(0, Math.max(5, word.length - 3))}`);
  });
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
  return (data.items || []).filter((r) => !r.private && r.description).map(repo).filter((r) => relevant(r, q)).slice(0, limit);
}

// Best matches first. Nothing for the full query: try its first three words, then its first two.
export async function searchRepos(q, env, { limit = 5 } = {}) {
  const words = cleanQuery(q).split(" ").filter(Boolean);
  if (!words.length) return [];
  const tries = [...new Set([words.length, 3, 2])].filter((n) => n <= words.length).sort((a, b) => b - a);
  for (const n of tries) {
    const found = await query(words.slice(0, n).join(" "), env, limit);
    if (found.length) return found;
  }
  return [];
}
