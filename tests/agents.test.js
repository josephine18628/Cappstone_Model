import { test } from "node:test";
import assert from "node:assert/strict";
import { createD1 } from "./helpers/d1.js";
import { sha256 } from "../lib/auth.js";
import { userFromBearer, createPersonalToken, validRedirect } from "../lib/agents.js";
import { wellKnown } from "../lib/oauth-meta.js";
import * as register from "../functions/oauth/register.js";
import * as authorize from "../functions/oauth/authorize.js";
import * as token from "../functions/oauth/token.js";
import * as revoke from "../functions/oauth/revoke.js";
import * as approve from "../functions/api/oauth/approve.js";
import * as agents from "../functions/api/account/agents/index.js";
import * as agent from "../functions/api/account/agents/[id].js";

const user = { id: "u1", name: "Ama", email: "ama@example.com" };
function setup() {
  const DB = createD1();
  DB.raw.prepare("INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, 'x', 0)").run(user.id, user.name, user.email);
  return { DB, env: { DB } };
}
const bearer = (t) => new Request("https://k.test/mcp", { headers: { Authorization: `Bearer ${t}` } });

test("discovery documents point MCP clients at Kowari's OAuth endpoints", async () => {
  const pr = await wellKnown(new URL("https://k.test/.well-known/oauth-protected-resource/mcp")).json();
  assert.equal(pr.resource, "https://k.test/mcp");
  const as = await wellKnown(new URL("https://k.test/.well-known/oauth-authorization-server")).json();
  assert.equal(as.token_endpoint, "https://k.test/oauth/token");
  assert.deepEqual(as.code_challenge_methods_supported, ["S256"]);
  assert.equal(wellKnown(new URL("https://k.test/.well-known/other")), null);
});

test("redirect addresses: https, localhost, or an app scheme", () => {
  assert.ok(validRedirect("https://claude.ai/api/mcp/auth_callback"));
  assert.ok(validRedirect("http://localhost:6274/oauth/callback"));
  assert.ok(validRedirect("cursor://anysphere.cursor-mcp/oauth/callback"));
  assert.ok(!validRedirect("http://evil.example/cb"));
  assert.ok(!validRedirect("javascript:alert(1)"));
});

test("the full OAuth flow: register, authorize, approve, exchange with PKCE, use, refresh, revoke", async () => {
  const { env, DB } = setup();
  const reg = await register.onRequestPost({ request: new Request("https://k.test/oauth/register", { method: "POST", body: JSON.stringify({ client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"] }) }), env });
  assert.equal(reg.status, 201);
  const client = await reg.json();

  const verifier = "a".repeat(20) + "verifier-for-pkce-test-0123456789";
  const challenge = await sha256(verifier);
  const q = new URLSearchParams({ response_type: "code", client_id: client.client_id, redirect_uri: client.redirect_uris[0], code_challenge: challenge, code_challenge_method: "S256", state: "xyz" });
  const auth = await authorize.onRequestGet({ request: new Request(`https://k.test/oauth/authorize?${q}`), env });
  assert.equal(auth.status, 302);
  assert.match(auth.headers.get("Location"), /^https:\/\/k\.test\/connect\?/);
  // An unknown return address is never redirected to
  const evil = await authorize.onRequestGet({ request: new Request(`https://k.test/oauth/authorize?${new URLSearchParams({ ...Object.fromEntries(q), redirect_uri: "https://evil.example/cb" })}`), env });
  assert.equal(evil.status, 400);

  const ok = await (await approve.onRequestPost({ request: new Request("https://k.test/api/oauth/approve", { method: "POST", body: JSON.stringify({ approve: true, client_id: client.client_id, redirect_uri: client.redirect_uris[0], code_challenge: challenge, state: "xyz" }) }), env, data: { user } })).json();
  const back = new URL(ok.redirect);
  assert.equal(back.searchParams.get("state"), "xyz");
  const code = back.searchParams.get("code");

  const exchange = (verifierToUse) => token.onRequestPost({ request: new Request("https://k.test/oauth/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: client.client_id, redirect_uri: client.redirect_uris[0], code_verifier: verifierToUse }) }), env });
  const wrong = await exchange("wrong-verifier");
  assert.equal(wrong.status, 400, "a wrong verifier fails (and uses up the code)");

  // Start again with a fresh code
  const again = new URL((await (await approve.onRequestPost({ request: new Request("https://k.test/api/oauth/approve", { method: "POST", body: JSON.stringify({ approve: true, client_id: client.client_id, redirect_uri: client.redirect_uris[0], code_challenge: challenge }) }), env, data: { user } })).json()).redirect).searchParams.get("code");
  const tokRes = await token.onRequestPost({ request: new Request("https://k.test/oauth/token", { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code: again, client_id: client.client_id, redirect_uri: client.redirect_uris[0], code_verifier: verifier }) }), env });
  assert.equal(tokRes.status, 200);
  const tokens = await tokRes.json();
  assert.equal((await userFromBearer(bearer(tokens.access_token), env)).user.email, "ama@example.com");
  assert.equal((await userFromBearer(bearer(tokens.access_token), env)).token.name, "Claude");

  // Refresh: new pair, the old access token stops working
  const ref = await (await token.onRequestPost({ request: new Request("https://k.test/oauth/token", { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: client.client_id }) }), env })).json();
  assert.ok(ref.access_token && ref.access_token !== tokens.access_token);
  assert.equal(await userFromBearer(bearer(tokens.access_token), env), null);
  assert.ok(await userFromBearer(bearer(ref.access_token), env));
  // A refresh token works once
  const reuse = await token.onRequestPost({ request: new Request("https://k.test/oauth/token", { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.refresh_token }) }), env });
  assert.equal(reuse.status, 400);

  // Settings lists the connection once; disconnecting revokes everything of that grant
  const list = await (await agents.onRequestGet({ env, data: { user } })).json();
  assert.equal(list.apps.length, 1);
  await agent.onRequestDelete({ env, data: { user }, params: { id: list.apps[0].id } });
  assert.equal(await userFromBearer(bearer(ref.access_token), env), null);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) AS n FROM api_tokens WHERE revoked_at IS NULL").get().n, 0);
});

test("declining sends the app an access_denied error", async () => {
  const { env } = setup();
  const client = await (await register.onRequestPost({ request: new Request("https://k.test/oauth/register", { method: "POST", body: JSON.stringify({ redirect_uris: ["https://chatgpt.com/cb"] }) }), env })).json();
  const res = await (await approve.onRequestPost({ request: new Request("https://k.test/api/oauth/approve", { method: "POST", body: JSON.stringify({ approve: false, client_id: client.client_id, redirect_uri: "https://chatgpt.com/cb", state: "s" }) }), env, data: { user } })).json();
  assert.equal(new URL(res.redirect).searchParams.get("error"), "access_denied");
});

test("personal tokens: created once, listed by prefix, revocable; revoke endpoint works on OAuth tokens", async () => {
  const { env } = setup();
  const res = await agents.onRequestPost({ request: new Request("https://k.test/api/account/agents", { method: "POST", body: JSON.stringify({ name: "Claude Code" }) }), env, data: { user } });
  const { token: t, id } = await res.json();
  assert.match(t, /^kow_/);
  const list = await (await agents.onRequestGet({ env, data: { user } })).json();
  assert.equal(list.tokens[0].prefix, t.slice(0, 12));
  assert.equal(JSON.stringify(list).includes(t), false, "the token itself is never shown again");
  assert.ok(await userFromBearer(bearer(t), env));
  await agent.onRequestDelete({ env, data: { user }, params: { id } });
  assert.equal(await userFromBearer(bearer(t), env), null);
  assert.equal((await revoke.onRequestPost({ request: new Request("https://k.test/oauth/revoke", { method: "POST", body: "token=nonsense" }), env })).status, 200);
  const { token: other } = await createPersonalToken(env, user.id, "x");
  assert.equal(await userFromBearer(bearer(other + "x"), env), null);
});

test("a connected app still shows when it was last used after its access token expires", async () => {
  const DB = createD1();
  const run = (sql, ...a) => DB.raw.prepare(sql).run(...a);
  run("INSERT INTO users (id, name, email, password_hash, created_at) VALUES ('u1', 'Ama', 'ama@example.com', 'x', 0)");
  const now = Date.now();
  const hour = 3600000;
  // Claude connected 3 h ago; its first access token (used 2 h ago) expired; a refreshed one (used 90 min ago) expired too
  run("INSERT INTO api_tokens (id, user_id, kind, name, token_hash, prefix, parent_id, created_at, expires_at, last_used_at) VALUES ('a1', 'u1', 'oauth', 'Claude', 'h1', 'kat_', NULL, ?, ?, ?)", now - 3 * hour, now - 2 * hour, now - 2 * hour);
  run("INSERT INTO api_tokens (id, user_id, kind, name, token_hash, prefix, parent_id, created_at, expires_at, last_used_at, revoked_at) VALUES ('r1', 'u1', 'refresh', 'Claude', 'h2', 'krt_', 'a1', ?, ?, NULL, ?)", now - 3 * hour, now + 90 * 24 * hour, now - 2 * hour);
  run("INSERT INTO api_tokens (id, user_id, kind, name, token_hash, prefix, parent_id, created_at, expires_at, last_used_at) VALUES ('a2', 'u1', 'oauth', 'Claude', 'h3', 'kat_', 'a1', ?, ?, ?)", now - 2 * hour, now - hour, now - 1.5 * hour);
  run("INSERT INTO api_tokens (id, user_id, kind, name, token_hash, prefix, parent_id, created_at, expires_at) VALUES ('r2', 'u1', 'refresh', 'Claude', 'h4', 'krt_', 'a1', ?, ?)", now - 2 * hour, now + 90 * 24 * hour);
  // A disconnected app (everything revoked) is not listed
  run("INSERT INTO api_tokens (id, user_id, kind, name, token_hash, prefix, created_at, expires_at, last_used_at, revoked_at) VALUES ('x1', 'u1', 'oauth', 'ChatGPT', 'h5', 'kat_', ?, ?, ?, ?)", now - hour, now + hour, now - hour, now - 1000);
  const res = await agents.onRequestGet({ env: { DB }, data: { user: { id: "u1" } } });
  const { apps } = await res.json();
  assert.equal(apps.length, 1);
  assert.equal(apps[0].name, "Claude");
  assert.equal(apps[0].id, "a1");
  assert.equal(apps[0].lastUsedAt, now - 1.5 * hour);
  assert.equal(apps[0].connectedAt, now - 3 * hour);
});
