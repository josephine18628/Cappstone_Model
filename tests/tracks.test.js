import { test } from "node:test";
import assert from "node:assert/strict";
import { createD1 } from "./helpers/d1.js";
import { fakeAi } from "./helpers/fake-ai.js";
import { onRequestPost as createChat } from "../functions/api/ideas/index.js";
import { onRequestPatch as editChat } from "../functions/api/ideas/[id]/index.js";

const user = { id: "u1", name: "Ama Mensah", email: "ama@example.com" };

function setup() {
  const DB = createD1();
  DB.raw.prepare("INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, 'x', ?)").run(user.id, user.name, user.email, Date.now());
  const AI = fakeAi({ coach: () => ({ reply: "Hi Ama, does this sound right?", quick_replies: [], brief: {}, coverage: {}, ready: false }) });
  return { DB, AI };
}
const post = (env, body) => createChat({ request: new Request("https://k.test/api/ideas", { method: "POST", body: JSON.stringify(body) }), env, data: { user } });

test("a new idea chat needs exactly one track", async () => {
  const env = setup();
  const none = await post(env, { mode: "find" });
  assert.equal(none.status, 400);
  assert.match((await none.json()).error, /Choose a track/);

  const res = await post(env, { mode: "find", track: "thesis" });
  assert.equal(res.status, 201);
  const row = env.DB.raw.prepare("SELECT tracks, coverage FROM idea_chats").get();
  assert.deepEqual(JSON.parse(row.tracks), ["thesis"]);
  assert.equal(JSON.parse(row.coverage).track >= 1, true, "the chosen track counts as known");

  // Older clients sending a list keep only the first valid track
  await post(env, { mode: "find", tracks: ["nonsense", "applied", "thesis"] });
  const tracks = env.DB.raw.prepare("SELECT tracks FROM idea_chats ORDER BY created_at DESC, rowid DESC").get().tracks;
  assert.deepEqual(JSON.parse(tracks), ["applied"]);
});

test("switching a chat's track replaces it rather than adding one", async () => {
  const env = setup();
  const { chat } = await (await post(env, { mode: "find", track: "applied" })).json();
  const id = chat.id;
  const patch = (body) => editChat({ request: new Request(`https://k.test/api/ideas/${id}`, { method: "PATCH", body: JSON.stringify(body) }), env, data: { user }, params: { id } });
  assert.equal((await patch({ track: "entrepreneurship" })).status, 200);
  assert.deepEqual(JSON.parse(env.DB.raw.prepare("SELECT tracks FROM idea_chats WHERE id = ?").get(id).tracks), ["entrepreneurship"]);
  assert.equal((await patch({ track: "both" })).status, 400);
});
