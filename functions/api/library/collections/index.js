import { json, readJson } from "../../../../lib/auth.js";
import { cleanName } from "../../../../lib/library.js";

const MAX_COLLECTIONS = 100;

export async function onRequestPost({ request, env, data }) {
  const body = (await readJson(request)) || {};
  const name = cleanName(body.name, 80);
  if (!name) return json({ error: "Give the collection a name.", field: "name" }, 400);
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM collections WHERE user_id = ?").bind(data.user.id).first();
  if (n >= MAX_COLLECTIONS) return json({ error: `You can have up to ${MAX_COLLECTIONS} collections.` }, 400);

  const collection = { id: crypto.randomUUID(), name, description: cleanName(body.description, 300), created_at: Date.now(), count: 0 };
  await env.DB.prepare("INSERT INTO collections (id, user_id, name, description, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(collection.id, data.user.id, collection.name, collection.description, collection.created_at)
    .run();
  return json({ collection }, 201);
}
