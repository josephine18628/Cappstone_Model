import { test } from "node:test";
import assert from "node:assert/strict";
import { createD1 } from "./helpers/d1.js";
import { cleanBody, validEmoji, plainText } from "../lib/messages.js";
import * as messages from "../functions/api/projects/[id]/messages/index.js";
import * as read from "../functions/api/projects/[id]/messages/read.js";
import * as message from "../functions/api/messages/[id]/index.js";
import * as reactions from "../functions/api/messages/[id]/reactions.js";
import * as mentions from "../functions/api/messages/mentions.js";

const ama = { id: "u1", name: "Ama Mensah", email: "ama@example.com" };
const kofi = { id: "u2", name: "Kofi Boateng", email: "kofi@example.com" };
const esi = { id: "u3", name: "Esi", email: "esi@example.com" };

function setup() {
  const DB = createD1();
  const run = (sql, ...a) => DB.raw.prepare(sql).run(...a);
  for (const u of [ama, kofi, esi]) run("INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, 'x', 0)", u.id, u.name, u.email);
  run("INSERT INTO projects (id, owner_id, title, description, stage, created_at, updated_at) VALUES ('p1', 'u1', 'Tutor', '', 'proposal', 0, 0)");
  run("INSERT INTO team_members (owner_id, member_id, joined_at) VALUES ('u1', 'u2', 0)");
  run("INSERT INTO project_members (project_id, email, added_at) VALUES ('p1', 'kofi@example.com', 0)");
  run("INSERT INTO tasks (id, project_id, title, created_at, updated_at) VALUES ('task-0001', 'p1', 'Draft consent form', 0, 0)");
  const env = { DB };
  const call = async (mod, method, { user = ama, body, params = { id: "p1" }, query = "" } = {}) => {
    const res = await mod[`onRequest${method}`]({ request: new Request(`https://k.test/x${query}`, { method: method.toUpperCase(), body: body ? JSON.stringify(body) : undefined }), env, data: { user }, params });
    return { status: res.status, body: await res.json() };
  };
  return { DB, call };
}

test("cleanBody keeps tokens only for real people and tasks", () => {
  const people = [{ email: "kofi@example.com", name: "Kofi Boateng" }];
  const out = cleanBody("  Hey @[Kofi](KOFI@example.com) and @[Mallory](evil@x.com), see #[Draft](task-0001) and #[Nope](task-9999)  ", { people, taskIds: ["task-0001"] });
  assert.equal(out.body, "Hey @[Kofi Boateng](kofi@example.com) and @Mallory, see #[Draft](task-0001) and #Nope");
  assert.deepEqual(out.mentions, ["kofi@example.com"]);
  assert.equal(plainText(out.body), "Hey @Kofi Boateng and @Mallory, see #Draft and #Nope");
  assert.ok(validEmoji("👍") && validEmoji("👍🏽") && validEmoji("🇬🇭") && validEmoji("❤️"));
  assert.ok(!validEmoji("hi") && !validEmoji("<script>") && !validEmoji(""));
});

test("teammates talk, mention, reply and react; outsiders can't see the conversation", async () => {
  const { call } = setup();
  assert.equal((await call(messages, "Get", { user: esi })).status, 404);
  const first = await call(messages, "Post", { body: { body: "Morning @[Kofi](kofi@example.com)! Can you take #[Draft consent form](task-0001)? 🙏" } });
  assert.equal(first.status, 201);
  const id = first.body.message.id;

  // Kofi sees one unread message that mentions him
  assert.deepEqual(await call(messages, "Get", { user: kofi, query: "?count=1" }).then((r) => [r.body.unread, r.body.mentions]), [1, 1]);
  const feed = await call(mentions, "Get", { user: kofi, params: {} });
  assert.equal(feed.body.mentions[0].text, "Morning @Kofi Boateng! Can you take #Draft consent form? 🙏");

  const reply = await call(messages, "Post", { user: kofi, body: { body: "On it", replyTo: id } });
  assert.equal(reply.body.message.replyTo.name, "Ama Mensah");
  await call(reactions, "Post", { user: kofi, params: { id }, body: { emoji: "👍" } });
  await call(reactions, "Post", { params: { id }, body: { emoji: "👍" } });
  assert.equal((await call(reactions, "Post", { params: { id }, body: { emoji: "nope" } })).status, 400);

  const list = await call(messages, "Get");
  assert.equal(list.body.messages.length, 2);
  assert.deepEqual(list.body.messages[0].reactions, [{ emoji: "👍", count: 2, mine: true, names: ["Kofi Boateng", "Ama Mensah"] }]);
  assert.equal(list.body.people.length, 2);
  assert.equal(list.body.tasks[0].title, "Draft consent form");
  // Kofi's reply counts as Kofi having read it; Ama has one unread (the reply)
  assert.equal(list.body.unread, 1);
  await call(read, "Post");
  assert.equal((await call(messages, "Get", { query: "?count=1" })).body.unread, 0);
  assert.equal((await call(mentions, "Get", { user: kofi, params: {} })).body.mentions.length, 0, "replying marked it read");
});

test("edits and deletes: authors edit, authors or the owner delete, and polling picks up changes", async () => {
  const { call } = setup();
  const mine = await call(messages, "Post", { user: kofi, body: { body: "Typo here" } });
  const id = mine.body.message.id;
  const before = Date.now() - 1;
  assert.equal((await call(message, "Patch", { params: { id }, body: { body: "Hijack" } })).status, 403, "only the author edits");
  assert.equal((await call(message, "Patch", { user: kofi, params: { id }, body: { body: "Fixed" } })).status, 200);
  const changed = await call(messages, "Get", { query: `?since=${before}` });
  assert.equal(changed.body.messages[0].body, "Fixed");
  assert.ok(changed.body.messages[0].editedAt);
  assert.equal((await call(message, "Delete", { params: { id } })).status, 200, "the project owner can delete");
  const after = await call(messages, "Get");
  assert.equal(after.body.messages[0].deleted, true);
  assert.equal(after.body.messages[0].body, "");
  assert.equal((await call(messages, "Post", { body: { body: "   " } })).status, 400);
});
