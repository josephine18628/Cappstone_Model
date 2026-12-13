import { json, readJson } from "../../../lib/auth.js";
import { ensurePaper } from "../../../lib/library.js";

export async function onRequestPost({ request, env, data }) {
  const body = await readJson(request);
  const paperId = body && (await ensurePaper(env, body.id));
  if (!paperId) return json({ error: "We couldn't find this paper." }, 404);
  await env.DB.prepare("INSERT OR IGNORE INTO bookmarks (user_id, paper_id, created_at) VALUES (?, ?, ?)").bind(data.user.id, paperId, Date.now()).run();
  return json({ ok: true, id: paperId });
}

// Removing a bookmark also takes the paper out of the user's collections
export async function onRequestDelete({ request, env, data }) {
  const paperId = new URL(request.url).searchParams.get("id") || "";
  await env.DB.batch([
    env.DB.prepare("DELETE FROM bookmarks WHERE user_id = ? AND paper_id = ?").bind(data.user.id, paperId),
    env.DB.prepare("DELETE FROM collection_papers WHERE paper_id = ? AND collection_id IN (SELECT id FROM collections WHERE user_id = ?)").bind(paperId, data.user.id),
  ]);
  return json({ ok: true });
}
