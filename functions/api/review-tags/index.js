// A supervisor's own review tags
import { json, readJson } from "../../../lib/auth.js";
import { TAG_COLORS, cleanTagName } from "../../../lib/reviews.js";

export async function onRequestGet({ env, data }) {
  const { results } = await env.DB.prepare("SELECT id, name, color FROM review_tags WHERE owner_id = ? ORDER BY name").bind(data.user.id).all();
  return json({ tags: results });
}

export async function onRequestPost({ request, env, data }) {
  const body = (await readJson(request)) || {};
  const name = cleanTagName(body.name);
  if (!name) return json({ error: "Give the tag a name." }, 400);
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM review_tags WHERE owner_id = ?").bind(data.user.id).first();
  if (n >= 60) return json({ error: "You have plenty of tags already. Delete some first." }, 400);
  const color = TAG_COLORS.includes(body.color) ? body.color : TAG_COLORS[n % TAG_COLORS.length];
  const tag = { id: crypto.randomUUID(), name, color };
  try {
    await env.DB.prepare("INSERT INTO review_tags (id, owner_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)").bind(tag.id, data.user.id, name, color, Date.now()).run();
  } catch {
    return json({ error: "You already have a tag with that name." }, 409);
  }
  return json({ tag }, 201);
}
