// Connecting a person's GitHub account (a GitHub App acting on their behalf) and working with a project's
// repository: create it, link it, read files, commit changes.
//
// Settings: GITHUB_APP_CLIENT_ID and GITHUB_APP_SLUG (public, in wrangler.toml), GITHUB_APP_CLIENT_SECRET and
// KOWARI_SECRET_KEY (secrets). The GitHub App asks for Repository permissions Contents (read & write),
// Administration (read & write, to create repositories) and Metadata (read, always on).
//
// Sign-in is GitHub's web flow with state and PKCE. Access tokens last 8 hours and refresh tokens 6 months;
// each refresh replaces both. Tokens are stored encrypted, and a person's token is only ever used for them.
import { encrypt, decrypt, hasSecretKey, b64url } from "./crypto.js";

const API = "https://api.github.com";
const VERSION = "2026-03-10";
export const CALLBACK_PATH = "/api/github/callback";

export class GitHubAppError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function appConfig(env) {
  return {
    clientId: env.GITHUB_APP_CLIENT_ID || "",
    clientSecret: env.GITHUB_APP_CLIENT_SECRET || env.GITHUB_CLIENT_SECRET || "",
    slug: env.GITHUB_APP_SLUG || "",
  };
}
// What's missing for people to connect GitHub (empty: ready)
export function appMissing(env) {
  const c = appConfig(env);
  return [!c.clientId && "GITHUB_APP_CLIENT_ID", !c.clientSecret && "GITHUB_APP_CLIENT_SECRET", !c.slug && "GITHUB_APP_SLUG", !hasSecretKey(env) && "KOWARI_SECRET_KEY"].filter(Boolean);
}
export const installUrl = (env) => `https://github.com/apps/${encodeURIComponent(appConfig(env).slug)}/installations/new`;

// ---------- sign-in ----------
async function sha256url(text) {
  return b64url.encode(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
}
const randomUrl = (n) => b64url.encode(crypto.getRandomValues(new Uint8Array(n)));

// Only same-site paths (never another site) to come back to
export function safeReturn(path) {
  const p = String(path || "");
  return /^\/(?!\/)[\w\-./?=&#%]*$/.test(p) ? p.slice(0, 300) : "/settings";
}

export async function startSignIn(env, userId, origin, returnTo) {
  const missing = appMissing(env);
  if (missing.length) throw new GitHubAppError(503, `GitHub isn't set up yet (missing ${missing.join(", ")}).`, "not_configured");
  const state = randomUrl(24);
  const verifier = randomUrl(48);
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM github_oauth_states WHERE expires_at < ?").bind(now),
    env.DB.prepare("INSERT INTO github_oauth_states (state, user_id, code_verifier, return_to, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(state, userId, verifier, safeReturn(returnTo), now, now + 10 * 60 * 1000),
  ]);
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", appConfig(env).clientId);
  url.searchParams.set("redirect_uri", origin + CALLBACK_PATH);
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", await sha256url(verifier));
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

async function tokenRequest(env, params) {
  const c = appConfig(env);
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": "Kowari/1.0" },
    body: JSON.stringify({ client_id: c.clientId, client_secret: c.clientSecret, ...params }),
    signal: AbortSignal.timeout(10000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error || !body.access_token) throw new GitHubAppError(400, body.error_description || "GitHub didn't accept the sign-in.", body.error || "token_failed");
  return body;
}

async function storeTokens(env, userId, tokens, profile) {
  const now = Date.now();
  const access = await encrypt(env, tokens.access_token);
  const refresh = tokens.refresh_token ? await encrypt(env, tokens.refresh_token) : null;
  const accessExp = tokens.expires_in ? now + Number(tokens.expires_in) * 1000 : null;
  const refreshExp = tokens.refresh_token_expires_in ? now + Number(tokens.refresh_token_expires_in) * 1000 : null;
  if (profile) {
    await env.DB.prepare(
      `INSERT INTO github_accounts (user_id, github_id, login, name, avatar_url, access_token, access_expires_at, refresh_token, refresh_expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET github_id = excluded.github_id, login = excluded.login, name = excluded.name, avatar_url = excluded.avatar_url,
         access_token = excluded.access_token, access_expires_at = excluded.access_expires_at, refresh_token = excluded.refresh_token, refresh_expires_at = excluded.refresh_expires_at, updated_at = excluded.updated_at`,
    ).bind(userId, profile.id, profile.login, profile.name || null, profile.avatar_url || null, access, accessExp, refresh, refreshExp, now, now).run();
  } else {
    await env.DB.prepare("UPDATE github_accounts SET access_token = ?, access_expires_at = ?, refresh_token = ?, refresh_expires_at = ?, updated_at = ? WHERE user_id = ?")
      .bind(access, accessExp, refresh, refreshExp, now, userId).run();
  }
}

// GitHub sends the person back with ?code&state: exchange it, remember who they are on GitHub
export async function finishSignIn(env, userId, origin, { code, state }) {
  const row = await env.DB.prepare("DELETE FROM github_oauth_states WHERE state = ? RETURNING user_id, code_verifier, return_to, expires_at").bind(String(state || "")).first();
  if (!row || row.user_id !== userId || row.expires_at < Date.now()) throw new GitHubAppError(400, "That GitHub sign-in link expired or wasn't yours. Start again.", "bad_state");
  if (!code) throw new GitHubAppError(400, "GitHub didn't send a sign-in code.", "no_code");
  const tokens = await tokenRequest(env, { code, redirect_uri: origin + CALLBACK_PATH, code_verifier: row.code_verifier });
  const profile = await gh(tokens.access_token, "GET", "/user");
  await storeTokens(env, userId, tokens, profile);
  return { returnTo: row.return_to, login: profile.login };
}

// A working access token for this person (refreshed when it's about to expire), or null if not connected
export async function userToken(env, userId) {
  const row = await env.DB.prepare("SELECT * FROM github_accounts WHERE user_id = ?").bind(userId).first();
  if (!row) return null;
  const now = Date.now();
  if (!row.access_expires_at || row.access_expires_at - 60_000 > now) return decrypt(env, row.access_token);
  if (!row.refresh_token || (row.refresh_expires_at && row.refresh_expires_at < now)) {
    await env.DB.prepare("DELETE FROM github_accounts WHERE user_id = ?").bind(userId).run();
    return null;
  }
  try {
    const tokens = await tokenRequest(env, { grant_type: "refresh_token", refresh_token: await decrypt(env, row.refresh_token) });
    await storeTokens(env, userId, tokens, null);
    return tokens.access_token;
  } catch (err) {
    // The grant was revoked on GitHub (or the refresh token was already used): they connect again
    if (err.status === 400) await env.DB.prepare("DELETE FROM github_accounts WHERE user_id = ?").bind(userId).run();
    throw err;
  }
}

export async function account(env, userId) {
  return env.DB.prepare("SELECT github_id, login, name, avatar_url, created_at FROM github_accounts WHERE user_id = ?").bind(userId).first();
}

// Disconnect: revoke Kowari's authorization on GitHub, then forget the tokens
export async function disconnect(env, userId) {
  const c = appConfig(env);
  try {
    const token = await userToken(env, userId);
    if (token && c.clientId && c.clientSecret) {
      await fetch(`${API}/applications/${encodeURIComponent(c.clientId)}/grant`, {
        method: "DELETE",
        headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": VERSION, "User-Agent": "Kowari/1.0", Authorization: `Basic ${btoa(`${c.clientId}:${c.clientSecret}`)}`, "Content-Type": "application/json" },
        body: JSON.stringify({ access_token: token }),
        signal: AbortSignal.timeout(8000),
      });
    }
  } catch {
    // forgetting the tokens below is what matters
  }
  await env.DB.prepare("DELETE FROM github_accounts WHERE user_id = ?").bind(userId).run();
}

// ---------- the GitHub API, as the person ----------
// GitHub sometimes answers 502/503/504 ("No server is currently available…") for a moment. Reads are tried
// again twice after a short pause; changes aren't, since they might have gone through.
const RETRY_DELAYS = [400, 1200];
export async function gh(token, method, path, body, { retries = method === "GET" ? RETRY_DELAYS.length : 0 } = {}) {
  let res;
  for (let attempt = 0; ; attempt++) {
    res = await fetch(API + path, {
      method,
      headers: {
        Accept: "application/vnd.github+json", "X-GitHub-Api-Version": VERSION, "User-Agent": "Kowari/1.0",
        Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(12000),
    });
    if (!(res.status >= 502 && res.status <= 504) || attempt >= retries) break;
    await new Promise((r) => setTimeout(r, RETRY_DELAYS[attempt] || 1200));
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.message || `GitHub answered HTTP ${res.status}`;
    const plain = res.status === 401 ? "GitHub no longer accepts Kowari's access: connect GitHub again."
      : res.status >= 502 && res.status <= 504 ? "GitHub is having trouble right now. Try again in a minute."
      : res.status === 403 && /rate limit/i.test(msg) ? "GitHub's limit was reached. Try again in a minute."
      // GitHub refuses changes under .github/workflows unless the app has the Workflows permission
      : /without [`'"]?workflows?[`'"]? permission/i.test(msg) ? "Files in .github/workflows can only be changed when the Kowari GitHub app has the “Workflows” permission. Add it under the app's Permissions on GitHub (and accept the change), or add the workflow file on GitHub directly."
      : res.status === 403 && /not accessible by integration/i.test(msg) ? "The Kowari GitHub app isn't allowed to do this. The person who manages the app can add the permission it needs under the app's Permissions on GitHub."
      : res.status === 403 || res.status === 404 ? "Kowari can't reach that repository. Make sure the Kowari app is installed on it (Install on GitHub)."
      : res.status === 409 ? "That file changed on GitHub since you opened it. Reload it and make your change again."
      : res.status === 422 ? reason422(data) || msg
      : msg;
    const error = new GitHubAppError(res.status, plain, data.errors && data.errors[0] && data.errors[0].code);
    error.github = msg; // GitHub's own words ("This repository is empty.")
    throw error;
  }
  return data;
}

// GitHub's reason for a 422 sits in errors[], as text or as { message } ("Review Can not approve your own pull
// request", "Reference already exists"); "Unprocessable Entity" alone says nothing
function reason422(data) {
  const e = data.errors && data.errors[0];
  const text = typeof e === "string" ? e : e && (e.message || (e.code === "already_exists" ? `That ${e.field || "name"} already exists.` : null));
  if (!text) return data.message && data.message !== "Unprocessable Entity" ? data.message : null;
  if (/can ?not approve your own pull request/i.test(text)) return "GitHub doesn't let you approve your own pull request. Leave a comment instead, or ask a teammate to approve it.";
  return text.replace(/^Review /, "");
}

// Installations of the Kowari app this person can use, and the repositories in them
export async function installations(token) {
  const data = await gh(token, "GET", "/user/installations?per_page=100");
  return (data.installations || []).map((i) => ({ id: i.id, account: i.account?.login, type: i.account?.type, selection: i.repository_selection }));
}

export async function listRepos(token) {
  const out = [];
  for (const inst of await installations(token)) {
    const data = await gh(token, "GET", `/user/installations/${inst.id}/repositories?per_page=100`);
    for (const r of data.repositories || []) out.push(repoShape(r));
  }
  return out.sort((a, b) => (b.pushedAt || "").localeCompare(a.pushedAt || ""));
}

// owner/name as GitHub allows them, never "." or ".." (which would change the API path)
export const validFullName = (s) => /^[\w.-]+\/[\w.-]+$/.test(String(s || "")) && !String(s).split("/").some((p) => p === "." || p === "..");

export function repoShape(r) {
  return { id: r.id, fullName: r.full_name, name: r.name, owner: r.owner?.login, url: r.html_url, private: Boolean(r.private), defaultBranch: r.default_branch || "main", description: r.description || "", pushedAt: r.pushed_at || "" };
}

// A repository name GitHub accepts, from a project title
// Ghanaian letters first (Ɔ, Ɛ and Ŋ have no decomposition to plain letters)
const LETTERS = { "ɔ": "o", "Ɔ": "o", "ɛ": "e", "Ɛ": "e", "ŋ": "ng", "Ŋ": "ng" };
export function repoName(title) {
  return String(title || "capstone-project").replace(/[ɔƆɛƐŋŊ]/g, (c) => LETTERS[c]).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "").replace(/-{2,}/g, "-").slice(0, 80) || "capstone-project";
}

export function readmeFor(project) {
  const lines = [`# ${project.title}`, "", project.description ? project.description.trim() : "A capstone project.", ""];
  if (project.stage) lines.push(`**Stage:** ${project.stage}`, "");
  lines.push("---", "", "Planned and written with [Kowari](https://kowari.visiostudioworks.com).", "");
  return lines.join("\n");
}

export async function createRepo(token, { name, description, isPrivate, readme }) {
  const repo = await gh(token, "POST", "/user/repos", { name, description: String(description || "").slice(0, 350), private: isPrivate !== false, auto_init: !readme, has_issues: true });
  if (readme) await writeFile(token, repo.full_name, { path: "README.md", content: readme, message: "Start the project README (from Kowari)", branch: repo.default_branch });
  return repoShape(repo);
}

export async function repoInfo(token, fullName) {
  return repoShape(await gh(token, "GET", `/repos/${fullName}`));
}

const encodePath = (p) => String(p || "").split("/").filter(Boolean).map(encodeURIComponent).join("/");
export function safeRepoPath(p) {
  const s = String(p || "").replace(/^\/+|\/+$/g, "");
  return s.length <= 400 && !s.split("/").some((part) => part === ".." || part === ".") && !/[\0\\]/.test(s) ? s : null;
}

// A folder: entries sorted folders first
export async function listFolder(token, fullName, path = "", ref) {
  const data = await gh(token, "GET", `/repos/${fullName}/contents/${encodePath(path)}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`);
  if (!Array.isArray(data)) throw new GitHubAppError(400, "That's a file, not a folder.", "not_folder");
  return data.map((e) => ({ name: e.name, path: e.path, type: e.type === "dir" ? "folder" : e.type, size: e.size || 0, sha: e.sha }))
    .sort((a, b) => (a.type === "folder") === (b.type === "folder") ? a.name.localeCompare(b.name) : a.type === "folder" ? -1 : 1);
}

const MAX_TEXT = 1_000_000;
const decodeBase64Utf8 = (b64) => new TextDecoder("utf-8", { fatal: false }).decode(Uint8Array.from(atob(b64.replace(/\n/g, "")), (c) => c.charCodeAt(0)));
const encodeUtf8Base64 = (text) => {
  const bytes = new TextEncoder().encode(text);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

// A file's text (and the sha needed to change it)
export async function readFile(token, fullName, path, ref) {
  const data = await gh(token, "GET", `/repos/${fullName}/contents/${encodePath(path)}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`);
  if (Array.isArray(data) || data.type !== "file") throw new GitHubAppError(400, "That's a folder, not a file.", "not_file");
  if (data.size > MAX_TEXT || !data.content) return { path: data.path, sha: data.sha, size: data.size, binary: true, url: data.html_url, content: null };
  const content = decodeBase64Utf8(data.content);
  const binary = content.includes("\u0000") || /�/.test(content.slice(0, 2000));
  return { path: data.path, sha: data.sha, size: data.size, binary, url: data.html_url, content: binary ? null : content };
}

// One file, one commit (sha: the version being replaced; omit to create a new file)
export async function writeFile(token, fullName, { path, content, message, sha, branch }) {
  const body = { message: String(message || `Update ${path}`).slice(0, 300), content: encodeUtf8Base64(String(content)), ...(sha ? { sha } : {}), ...(branch ? { branch } : {}) };
  const data = await gh(token, "PUT", `/repos/${fullName}/contents/${encodePath(path)}`, body);
  return { path, sha: data.content?.sha, commit: { sha: data.commit?.sha, url: data.commit?.html_url, message: body.message } };
}

// Several files in a single commit (Git Data API): blobs → tree on top of the branch → commit → move the branch
export async function commitFiles(token, fullName, { files, message, branch }) {
  const repo = await repoInfo(token, fullName);
  const ref = branch || repo.defaultBranch;
  const head = await gh(token, "GET", `/repos/${fullName}/git/ref/heads/${encodeURIComponent(ref)}`);
  const base = await gh(token, "GET", `/repos/${fullName}/git/commits/${head.object.sha}`);
  // Changing .github/workflows needs the app's Workflows permission; GitHub's refusal of a multi-file commit
  // doesn't always say so, so it's said here
  const workflowFiles = files.some((f) => /^\.github\/workflows\//.test(f.path));
  const explain = (err) => {
    if (workflowFiles && err instanceof GitHubAppError && (err.status === 403 || err.status === 404)) {
      throw new GitHubAppError(403, "Files in .github/workflows can only be changed when the Kowari GitHub app has the “Workflows” permission. Add it under the app's Permissions on GitHub (and accept the change), or add the workflow file on GitHub directly.", "workflows_permission");
    }
    throw err;
  };
  const tree = await gh(token, "POST", `/repos/${fullName}/git/trees`, {
    base_tree: base.tree.sha,
    tree: files.map((f) => (f.delete ? { path: f.path, mode: "100644", type: "blob", sha: null } : { path: f.path, mode: "100644", type: "blob", content: String(f.content) })),
  }).catch(explain);
  const commit = await gh(token, "POST", `/repos/${fullName}/git/commits`, { message: String(message).slice(0, 300), tree: tree.sha, parents: [head.object.sha] }).catch(explain);
  await gh(token, "PATCH", `/repos/${fullName}/git/refs/heads/${encodeURIComponent(ref)}`, { sha: commit.sha }).catch(explain);
  return { sha: commit.sha, url: `https://github.com/${fullName}/commit/${commit.sha}`, message: commit.message, files: files.length, branch: ref };
}

export async function recentCommits(token, fullName, { path, ref, limit = 15 } = {}) {
  const q = new URLSearchParams({ per_page: String(limit) });
  if (path) q.set("path", path);
  if (ref) q.set("sha", ref);
  const data = await gh(token, "GET", `/repos/${fullName}/commits?${q}`);
  return (data || []).map((c) => ({ sha: c.sha, short: c.sha.slice(0, 7), message: c.commit?.message || "", author: c.author?.login || c.commit?.author?.name || "", avatar: c.author?.avatar_url || null, at: c.commit?.author?.date || "", url: c.html_url }));
}

export async function branches(token, fullName) {
  const data = await gh(token, "GET", `/repos/${fullName}/branches?per_page=100`);
  return (data || []).map((b) => b.name);
}
