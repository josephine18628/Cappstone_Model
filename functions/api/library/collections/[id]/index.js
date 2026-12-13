import { json, readJson } from "../../../../../lib/auth.js";
import { cleanName, ownsCollection } from "../../../../../lib/library.js";

export async function onRequestPatch({ request, env, data, params }) {
  if (!(await ownsCollection(env, data.user.id, params.id))) return json({ error: "Collection not found." }, 404);
  const body = (await readJson(request)) || {};
  const name = cleanName(body.name, 80);
  if (!name) return json({ error: "Give the collection a name.", field: "name" }, 400);
  await env.DB.prepare("UPDATE collections SET name = ?, description = ? WHERE id = ?").bind(name, cleanName(body.description, 300), params.id).run();
  return json({ ok: true });
}

// Deleting a collection keeps the papers in the user's bookmarks
export async function onRequestDelete({ env, data, params }) {
  if (!(await ownsCollection(env, data.user.id, params.id))) return json({ error: "Collection not found." }, 404);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM collection_papers WHERE collection_id = ?").bind(params.id),
    env.DB.prepare("DELETE FROM collections WHERE id = ?").bind(params.id),
  ]);
  return json({ ok: true });
}
