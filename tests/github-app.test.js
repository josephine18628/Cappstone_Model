import { test } from "node:test";
import assert from "node:assert/strict";
import { createD1 } from "./helpers/d1.js";
import { encrypt, decrypt } from "../lib/crypto.js";
import { startSignIn, finishSignIn, userToken, safeReturn, repoName, appMissing, disconnect } from "../lib/github-app.js";
import { projectRepo } from "../lib/project-repo.js";
import * as repoIndex from "../functions/api/projects/[id]/repo/index.js";
import * as repoFile from "../functions/api/projects/[id]/repo/file.js";
import * as repoCommit from "../functions/api/projects/[id]/repo/commit.js";
import * as repoTree from "../functions/api/projects/[id]/repo/tree.js";
import * as repoCommits from "../functions/api/projects/[id]/repo/commits.js";
import * as callback from "../functions/api/github/callback.js";
import * as connect from "../functions/api/github/connect.js";
import * as accountApi from "../functions/api/github/account.js";
import { handleMessage } from "../lib/mcp/server.js";
import { gateFor } from "../lib/features.js";

const KEY = Buffer.from(new Uint8Array(32).map((_, i) => i * 7 + 1)).toString("base64");
const owner = { id: "u1", name: "Ama", email: "ama@example.com" };
const mate = { id: "u2", name: "Kofi", email: "kofi@example.com" };
const sup = { id: "u3", name: "Dr. Mensah", email: "mensah@example.com" };
const outsider = { id: "u9", name: "Out", email: "out@example.com" };

// ---------- a fake GitHub ----------
function fakeGitHub() {
  const gh = { tokens: {}, repos: {}, calls: [], revoked: [], refreshFails: false, installed: true };
  const repo = (full, extra = {}) => ({ id: Object.keys(gh.repos).length + 100, full_name: full, name: full.split("/")[1], owner: { login: full.split("/")[0] }, html_url: `https://github.com/${full}`, private: true, default_branch: "main", description: "", pushed_at: "2026-12-01T00:00:00Z", ...extra });
  gh.addRepo = (full, files = {}, extra) => { gh.repos[full] = { meta: repo(full, extra), files: { ...files }, commits: [{ sha: "c0", message: "Initial commit" }] }; return gh.repos[full]; };
  const who = (init) => {
    const auth = (init.headers && (init.headers.Authorization || init.headers.authorization)) || "";
    return gh.tokens[auth.replace(/^Bearer /, "")];
  };
  const res = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const b64 = (s) => Buffer.from(s, "utf8").toString("base64");
  gh.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    const method = (init.method || "GET").toUpperCase();
    const body = init.body ? JSON.parse(init.body) : null;
    gh.calls.push({ method, path: u.pathname, body });
    if (u.host === "github.com" && u.pathname === "/login/oauth/access_token") {
      if (body.client_secret !== "secret") return res(200, { error: "incorrect_client_credentials" });
      if (body.grant_type === "refresh_token") {
        if (gh.refreshFails || !gh.tokens["refresh:" + body.refresh_token]) return res(200, { error: "bad_refresh_token", error_description: "The refresh token is invalid" });
        delete gh.tokens["refresh:" + body.refresh_token];
        const login = "ama-gh";
        gh.tokens["access2"] = login;
        gh.tokens["refresh:refresh2"] = login;
        return res(200, { access_token: "access2", expires_in: 28800, refresh_token: "refresh2", refresh_token_expires_in: 15897600 });
      }
      if (body.code !== "good-code" || !body.code_verifier) return res(200, { error: "bad_verification_code" });
      gh.lastVerifier = body.code_verifier;
      gh.tokens["access1"] = "ama-gh";
      gh.tokens["refresh:refresh1"] = "ama-gh";
      return res(200, { access_token: "access1", expires_in: 28800, refresh_token: "refresh1", refresh_token_expires_in: 15897600 });
    }
    if (u.pathname.startsWith("/applications/") && method === "DELETE") { gh.revoked.push(body.access_token); return res(204); }
    const login = who(init);
    if (!login) return res(401, { message: "Bad credentials" });
    let m;
    if (u.pathname === "/user") return res(200, { id: 42, login, name: "Ama Mensah", avatar_url: "https://avatars/42" });
    if (u.pathname === "/user/installations") return res(200, { installations: gh.installed ? [{ id: 7, account: { login, type: "User" }, repository_selection: "selected" }] : [] });
    if ((m = u.pathname.match(/^\/user\/installations\/7\/repositories$/))) return res(200, { repositories: Object.values(gh.repos).map((r) => r.meta) });
    if (u.pathname === "/user/repos" && method === "POST") {
      const full = `${login}/${body.name}`;
      if (gh.repos[full]) return res(422, { message: "Repository creation failed.", errors: [{ message: "name already exists on this account" }] });
      gh.addRepo(full, {}, { private: body.private, description: body.description });
      return res(201, gh.repos[full].meta);
    }
    if (!(m = u.pathname.match(/^\/repos\/([^/]+\/[^/]+)(\/.*)?$/))) return res(404, { message: "Not Found" });
    const r = gh.repos[m[1]];
    if (!r) return res(404, { message: "Not Found" });
    const rest = m[2] || "";
    if (!rest) return res(200, r.meta);
    if ((m = rest.match(/^\/contents\/?(.*)$/))) {
      const path = decodeURIComponent(m[1] || "");
      if (method === "PUT") {
        const exists = r.files[path] !== undefined;
        if (exists && body.sha !== `sha-${path}-${r.files[path].length}`) return res(409, { message: "does not match" });
        r.files[path] = Buffer.from(body.content, "base64").toString("utf8");
        const sha = `c${r.commits.length}`;
        r.commits.unshift({ sha, message: body.message });
        return res(exists ? 200 : 201, { content: { sha: `sha-${path}-${r.files[path].length}` }, commit: { sha, html_url: `https://github.com/${r.meta.full_name}/commit/${sha}` } });
      }
      if (r.files[path] !== undefined) return res(200, { type: "file", path, sha: `sha-${path}-${r.files[path].length}`, size: Buffer.byteLength(r.files[path]), content: b64(r.files[path]), html_url: `https://github.com/${r.meta.full_name}/blob/main/${path}` });
      const prefix = path ? path + "/" : "";
      const names = new Map();
      for (const f of Object.keys(r.files)) if (f.startsWith(prefix)) { const n = f.slice(prefix.length).split("/"); names.set(n[0], n.length > 1 ? "dir" : "file"); }
      if (!names.size) return res(404, Object.keys(r.files).length ? { message: "Not Found" } : { message: "This repository is empty." });
      return res(200, [...names].map(([name, type]) => ({ name, path: prefix + name, type, size: type === "file" ? r.files[prefix + name].length : 0, sha: "x" })));
    }
    if (rest === "/branches") return res(200, [{ name: "main" }, { name: "dev" }]);
    if (rest.startsWith("/commits")) return res(200, r.commits.map((c) => ({ sha: c.sha + "0000000", commit: { message: c.message, author: { name: "Ama", date: "2026-12-14T09:00:00Z" } }, author: { login: "ama-gh", avatar_url: null }, html_url: `https://github.com/${r.meta.full_name}/commit/${c.sha}` })));
    if (rest === "/git/ref/heads/main") return res(200, { object: { sha: r.commits[0].sha } });
    if ((m = rest.match(/^\/git\/commits\/(.+)$/))) return res(200, { tree: { sha: "tree-" + m[1] } });
    if (rest === "/git/trees" && method === "POST") { gh.pendingTree = body.tree; return res(201, { sha: "newtree" }); }
    if (rest === "/git/commits" && method === "POST") { const sha = `c${r.commits.length}`; gh.pendingCommit = { sha, message: body.message, parents: body.parents }; return res(201, { sha, message: body.message }); }
    if (rest === "/git/refs/heads/main" && method === "PATCH") {
      for (const t of gh.pendingTree) { if (t.sha === null) delete r.files[t.path]; else r.files[t.path] = t.content; }
      r.commits.unshift({ sha: gh.pendingCommit.sha, message: gh.pendingCommit.message });
      return res(200, { object: { sha: body.sha } });
    }
    return res(404, { message: "Not Found" });
  };
  return gh;
}

function setup({ configured = true } = {}) {
  const DB = createD1();
  const run = (sql, ...a) => DB.raw.prepare(sql).run(...a);
  for (const u of [owner, mate, sup, outsider]) run("INSERT INTO users (id, name, email, password_hash, created_at, onboarded_at) VALUES (?, ?, ?, 'x', 0, 1)", u.id, u.name, u.email);
  run("INSERT INTO projects (id, owner_id, title, description, stage, created_at, updated_at) VALUES ('p1', 'u1', 'MoMo Ledger for Makola Traders', 'Track mobile money and credit.', 'building', 0, 0)");
  run("INSERT INTO team_members (owner_id, member_id, joined_at) VALUES ('u1', 'u2', 0), ('u1', 'u3', 0)");
  run("INSERT INTO project_members (project_id, email, added_at, role) VALUES ('p1', 'kofi@example.com', 0, 'member'), ('p1', 'mensah@example.com', 0, 'supervisor')");
  const env = { DB, KOWARI_SECRET_KEY: KEY, ...(configured ? { GITHUB_APP_CLIENT_ID: "Iv1.abc", GITHUB_APP_CLIENT_SECRET: "secret", GITHUB_APP_SLUG: "kowari-app" } : {}) };
  const gh = fakeGitHub();
  const real = globalThis.fetch;
  globalThis.fetch = gh.fetch;
  const restore = () => { globalThis.fetch = real; };
  const call = async (mod, method, { user = owner, body, params = { id: "p1" }, query = "" } = {}) => {
    const res = await mod[`onRequest${method}`]({ request: new Request(`https://k.test/x${query}`, { method: method.toUpperCase(), body: body ? JSON.stringify(body) : undefined }), env, data: { user }, params });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, location: res.headers.get("Location") };
  };
  // Connect a person (as if they went through GitHub's sign-in)
  const connectAs = async (user, login = "ama-gh") => {
    const url = new URL(await startSignIn(env, user.id, "https://k.test", "/project?id=p1#code"));
    await finishSignIn(env, user.id, "https://k.test", { code: "good-code", state: url.searchParams.get("state") });
    if (login !== "ama-gh") gh.tokens[(await userToken(env, user.id))] = login;
  };
  return { env, DB, gh, call, connectAs, restore };
}

test("tokens are encrypted at rest with a 32-byte key", async () => {
  const env = { KOWARI_SECRET_KEY: KEY };
  const sealed = await encrypt(env, "gho_secret_token");
  assert.match(sealed, /^v1\.[\w-]+\.[\w-]+$/);
  assert.ok(!sealed.includes("gho_secret_token"));
  assert.equal(await decrypt(env, sealed), "gho_secret_token");
  assert.notEqual(await encrypt(env, "same"), await encrypt(env, "same"), "a fresh IV each time");
  await assert.rejects(decrypt({ KOWARI_SECRET_KEY: Buffer.from(new Uint8Array(32)).toString("base64") }, sealed), "another key can't read it");
  await assert.rejects(encrypt({ KOWARI_SECRET_KEY: "short" }, "x"), /32 random bytes/);
  await assert.rejects(encrypt({}, "x"), /KOWARI_SECRET_KEY isn't set/);
});

test("sign-in: state and PKCE, single use, only for the person who started it, tokens stored encrypted", async () => {
  const { env, DB, gh, restore } = setup();
  try {
    assert.deepEqual(appMissing({ KOWARI_SECRET_KEY: KEY }), ["GITHUB_APP_CLIENT_ID", "GITHUB_APP_CLIENT_SECRET", "GITHUB_APP_SLUG"]);
    assert.deepEqual(appMissing({ KOWARI_SECRET_KEY: KEY, GITHUB_APP_CLIENT_ID: "a", GITHUB_APP_SLUG: "s", GITHUB_CLIENT_SECRET: "x" }), [], "the secret's shorter name works too");
    const url = new URL(await startSignIn(env, owner.id, "https://k.test", "/project?id=p1#code"));
    assert.equal(url.origin + url.pathname, "https://github.com/login/oauth/authorize");
    assert.equal(url.searchParams.get("redirect_uri"), "https://k.test/api/github/callback");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    const state = url.searchParams.get("state");
    await assert.rejects(finishSignIn(env, mate.id, "https://k.test", { code: "good-code", state }), /wasn't yours/);
    const url2 = new URL(await startSignIn(env, owner.id, "https://k.test", "/project?id=p1#code"));
    const done = await finishSignIn(env, owner.id, "https://k.test", { code: "good-code", state: url2.searchParams.get("state") });
    assert.equal(done.login, "ama-gh");
    assert.equal(done.returnTo, "/project?id=p1#code");
    // PKCE: the challenge GitHub saw matches the verifier Kowari sent at exchange
    const challenge = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(gh.lastVerifier))).toString("base64url");
    assert.equal(url2.searchParams.get("code_challenge"), challenge);
    await assert.rejects(finishSignIn(env, owner.id, "https://k.test", { code: "good-code", state: url2.searchParams.get("state") }), /expired/, "a state works once");
    const row = DB.raw.prepare("SELECT * FROM github_accounts WHERE user_id = 'u1'").get();
    assert.equal(row.login, "ama-gh");
    assert.ok(!row.access_token.includes("access1") && !row.refresh_token.includes("refresh1"), "no plain tokens in the database");
    assert.equal(await userToken(env, owner.id), "access1");
  } finally { restore(); }
});

test("tokens refresh before they expire (rotating both); a revoked grant means connecting again", async () => {
  const { env, DB, gh, connectAs, restore } = setup();
  try {
    await connectAs(owner);
    DB.raw.prepare("UPDATE github_accounts SET access_expires_at = ? WHERE user_id = 'u1'").run(Date.now() + 30_000);
    assert.equal(await userToken(env, owner.id), "access2", "refreshed a minute early");
    assert.equal(await userToken(env, owner.id), "access2");
    DB.raw.prepare("UPDATE github_accounts SET access_expires_at = ? WHERE user_id = 'u1'").run(Date.now() - 1);
    gh.refreshFails = true;
    await assert.rejects(userToken(env, owner.id));
    assert.equal(DB.raw.prepare("SELECT COUNT(*) AS n FROM github_accounts").get().n, 0, "forgotten");
    assert.equal(await userToken(env, owner.id), null);
  } finally { restore(); }
});

test("who can do what: owner manages, teammates commit with their own GitHub, supervisors read, outsiders nothing", async () => {
  const { env, gh, call, connectAs, restore } = setup();
  try {
    assert.equal((await call(repoIndex, "Post", { user: mate, body: { action: "create" } })).status, 403);
    assert.equal((await call(repoIndex, "Post", { body: { action: "create" } })).body.code, "not_connected");
    await connectAs(owner);
    const created = await call(repoIndex, "Post", { body: { action: "create" } });
    assert.equal(created.status, 201);
    assert.equal(created.body.repo.fullName, "ama-gh/momo-ledger-for-makola-traders");
    assert.equal(created.body.repo.private, true);
    assert.match(gh.repos["ama-gh/momo-ledger-for-makola-traders"].files["README.md"], /# MoMo Ledger for Makola Traders\n\nTrack mobile money and credit\./);
    const again = await call(repoIndex, "Post", { body: { action: "create" } });
    assert.equal(again.status, 422);
    assert.match(again.body.error, /already exists/);

    // Kofi (teammate) hasn't connected: can't read a private repository yet
    const g = await call(repoIndex, "Get", { user: mate });
    assert.deepEqual([g.body.you.canWrite, g.body.you.canRead, g.body.you.canManage], [false, false, false]);
    assert.equal((await call(repoTree, "Get", { user: mate })).body.code, "not_connected");
    await connectAs(mate, "kofi-gh");
    assert.equal((await call(repoIndex, "Get", { user: mate })).body.you.canWrite, true);
    // The supervisor reads but never writes
    await connectAs(sup, "mensah-gh");
    assert.equal((await call(repoTree, "Get", { user: sup })).status, 200);
    assert.match((await call(repoFile, "Put", { user: sup, body: { path: "x.txt", content: "x" } })).body.error, /Supervisors can read/);
    assert.equal((await call(repoIndex, "Get", { user: outsider })).status, 404);
    assert.equal((await call(repoIndex, "Delete", { user: mate })).status, 403);
  } finally { restore(); }
});

test("browse, read, edit with conflict detection, and commit several files at once", async () => {
  const { env, DB, gh, call, connectAs, restore } = setup();
  try {
    await connectAs(owner);
    gh.addRepo("ama-gh/ledger", { "README.md": "# Ledger", "src/app.py": "print('hi')\n", "src/util/sms.py": "def parse(): pass\n" });
    assert.equal((await call(repoIndex, "Post", { body: { action: "link", fullName: "ama-gh/ledger" } })).status, 201);
    assert.equal((await call(repoIndex, "Post", { body: { action: "link", fullName: "../etc" } })).status, 400);
    const top = await call(repoTree, "Get");
    assert.deepEqual(top.body.entries.map((e) => [e.name, e.type]), [["src", "folder"], ["README.md", "file"]], "folders first");
    assert.deepEqual((await call(repoTree, "Get", { query: "?path=src" })).body.entries.map((e) => e.name), ["util", "app.py"]);
    assert.equal((await call(repoTree, "Get", { query: "?path=../secrets" })).status, 400);
    const file = (await call(repoFile, "Get", { query: "?path=src/app.py" })).body.file;
    assert.equal(file.content, "print('hi')\n");

    const saved = await call(repoFile, "Put", { body: { path: "src/app.py", content: "print('akwaaba')\n", message: "Greet in Twi", sha: file.sha } });
    assert.equal(saved.status, 200);
    assert.equal(gh.repos["ama-gh/ledger"].files["src/app.py"], "print('akwaaba')\n");
    const stale = await call(repoFile, "Put", { body: { path: "src/app.py", content: "x", sha: file.sha } });
    assert.equal(stale.status, 409, "someone changed it on GitHub in between");
    assert.match(stale.body.error, /changed on GitHub/);
    assert.equal((await call(repoFile, "Put", { body: { path: "docs/notes.md", content: "Notes" } })).status, 201, "a new file");

    const multi = await call(repoCommit, "Post", { body: { message: "Add SMS parser tests", files: [{ path: "tests/test_sms.py", content: "def test(): pass\n" }, { path: "src/util/sms.py", content: "def parse(text): return text\n" }, { path: "README.md", delete: true }] } });
    assert.equal(multi.status, 201);
    assert.equal(multi.body.files, 3);
    const files = gh.repos["ama-gh/ledger"].files;
    assert.equal(files["tests/test_sms.py"], "def test(): pass\n");
    assert.equal(files["README.md"], undefined, "deleted");
    assert.equal((await call(repoCommit, "Post", { body: { files: [{ path: "a", content: "1" }, { path: "a", content: "2" }] } })).status, 400, "the same path twice");
    assert.equal((await call(repoCommit, "Post", { body: { files: Array.from({ length: 51 }, (_, i) => ({ path: `f${i}`, content: "" })) } })).status, 400);

    const commits = (await call(repoCommits, "Get")).body.commits;
    assert.equal(commits[0].message, "Add SMS parser tests");
    const activity = DB.raw.prepare("SELECT kind, detail FROM project_activity WHERE project_id = 'p1' ORDER BY id").all();
    assert.deepEqual(activity.map((a) => a.kind), ["repo", "commit", "commit", "commit"]);
  } finally { restore(); }
});

test("a public repository can be read without connecting (Kowari's read-only token); an empty one reads as empty", async () => {
  const { env, gh, call, connectAs, restore } = setup();
  try {
    await connectAs(owner);
    gh.addRepo("ama-gh/open-ledger", { "index.js": "1" }, { private: false });
    await call(repoIndex, "Post", { body: { action: "link", fullName: "ama-gh/open-ledger" } });
    env.GITHUB_TOKEN = "search-token";
    gh.tokens["search-token"] = "kowari-bot";
    const g = await call(repoIndex, "Get", { user: mate });
    assert.deepEqual([g.body.you.canRead, g.body.you.canWrite], [true, false]);
    assert.equal((await call(repoTree, "Get", { user: mate })).body.entries.length, 1);
    gh.addRepo("ama-gh/empty", {});
    await call(repoIndex, "Post", { body: { action: "link", fullName: "ama-gh/empty" } });
    assert.equal((await call(repoTree, "Get")).body.empty, true);
  } finally { restore(); }
});

test("the GitHub pages: connect, callback (back to the project), account status, disconnect revokes the grant", async () => {
  const { env, DB, gh, call, connectAs, restore } = setup();
  try {
    const start = await call(connect, "Get", { query: "?return=/project?id=p1%23code" });
    assert.equal(start.status, 302);
    const state = new URL(start.location).searchParams.get("state");
    const back = await call(callback, "Get", { query: `?code=good-code&state=${state}` });
    assert.equal(back.location, "https://k.test/project?id=p1&github=connected#code");
    assert.match((await call(callback, "Get", { query: "?code=good-code&state=forged" })).location, /\/settings\?github=error&reason=.*#github$/);
    assert.equal((await call(callback, "Get", { query: "?installation_id=7&setup_action=install" })).location, "https://k.test/settings?github=installed#github");
    const acct = await call(accountApi, "Get");
    assert.deepEqual([acct.body.connected, acct.body.login, acct.body.installed], [true, "ama-gh", true]);
    assert.equal(acct.body.installUrl, "https://github.com/apps/kowari-app/installations/new");
    gh.installed = false;
    assert.equal((await call(accountApi, "Get")).body.installed, false);
    await call(accountApi, "Delete");
    assert.deepEqual(gh.revoked, ["access1"], "Kowari's authorization is revoked on GitHub");
    assert.equal((await call(accountApi, "Get")).body.connected, false);
    assert.equal(safeReturn("//evil.example/x"), "/settings");
    assert.equal(safeReturn("https://evil.example"), "/settings");
    assert.equal(safeReturn("/project?id=p1#code"), "/project?id=p1#code");
    const notSetUp = await call(accountApi, "Get");
    assert.equal(notSetUp.body.available, true);
  } finally { restore(); }
});

test("not set up: the account says unavailable and connecting explains what's missing", async () => {
  const { call, restore } = setup({ configured: false });
  try {
    assert.equal((await call(accountApi, "Get")).body.available, false);
    const start = await call(connect, "Get");
    assert.equal(start.status, 503);
    assert.match(start.body.error, /GITHUB_APP_CLIENT_ID/);
  } finally { restore(); }
});

test("agents work in the repository as the person; the github feature gates it all", async () => {
  const { env, gh, connectAs, restore } = setup();
  try {
    await connectAs(owner);
    const ctx = { env, user: owner, agentName: "Claude" };
    const rpc = (name, args) => handleMessage(ctx, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
    const made = await rpc("create_project_repo", { project_id: "p1", private: false });
    assert.equal(made.result.isError, undefined, JSON.stringify(made.result));
    const repo = JSON.parse(made.result.content[0].text).repo;
    assert.equal(repo.fullName, "ama-gh/momo-ledger-for-makola-traders");
    const wrote = await rpc("write_repo_files", { project_id: "p1", message: "Scaffold the app", files: [{ path: "app/main.py", content: "print(1)\n" }, { path: "requirements.txt", content: "flask\n" }] });
    assert.equal(JSON.parse(wrote.result.content[0].text).files, 2);
    assert.equal(gh.repos[repo.fullName].files["requirements.txt"], "flask\n");
    const listed = JSON.parse((await rpc("list_repo_files", { project_id: "p1" })).result.content[0].text);
    assert.deepEqual(listed.entries.map((e) => e.name), ["app", "README.md", "requirements.txt"]);
    const read = JSON.parse((await rpc("read_repo_file", { project_id: "p1", path: "app/main.py" })).result.content[0].text);
    assert.equal(read.content, "print(1)\n");
    const info = JSON.parse((await rpc("project_repo", { project_id: "p1" })).result.content[0].text);
    assert.equal(info.recentCommits[0].message, "Scaffold the app");
    const blocked = await handleMessage({ env, user: mate, agentName: "Claude" }, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "write_repo_files", arguments: { project_id: "p1", message: "x", files: [{ path: "a", content: "b" }] } } });
    assert.match(blocked.result.content[0].text, /Connect your GitHub account first/);
    assert.equal(gateFor("/api/projects/p1/repo/file"), "github");
    assert.equal(gateFor("/api/github/connect"), "github");
  } finally { restore(); }
});

test("repository names from project titles", () => {
  assert.equal(repoName("MoMo Ledger for Makola Traders"), "momo-ledger-for-makola-traders");
  assert.equal(repoName("Ɔkwan: Twi–English Reader!"), "okwan-twi-english-reader");
  assert.equal(repoName("..."), "capstone-project");
});
