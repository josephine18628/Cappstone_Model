import { json, readJson } from "../../../../../lib/auth.js";
import { ensurePaper, ownsCollection } from "../../../../../lib/library.js";

// Adding to a collection also bookmarks the paper
export async function onRequestPost({ request, env, data, params }) {
  if (!(await ownsCollection(env, data.user.id, params.id))) return json({ error: "Collection not found." }, 404);
  const body = await readJson(request);
  const paperId = body && (await ensurePaper(env, body.id));
  if (!paperId) return json({ error: "We couldn't find this paper." }, 404);
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO bookmarks (user_id, paper_id, created_at) VALUES (?, ?, ?)").bind(data.user.id, paperId, now),
    env.DB.prepare("INSERT OR IGNORE INTO collection_papers (collection_id, paper_id, added_at) VALUES (?, ?, ?)").bind(params.id, paperId, now),
  ]);
  return json({ ok: true, id: paperId });
}

export async function onRequestDelete({ request, env, data, params }) {
  if (!(await ownsCollection(env, data.user.id, params.id))) return json({ error: "Collection not found." }, 404);
  const paperId = new URL(request.url).searchParams.get("paperId") || "";
  await env.DB.prepare("DELETE FROM collection_papers WHERE collection_id = ? AND paper_id = ?").bind(params.id, paperId).run();
  return json({ ok: true });
}
