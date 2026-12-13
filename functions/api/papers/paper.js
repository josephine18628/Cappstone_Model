import { json } from "../../../lib/auth.js";
import { parsePaperId, resolve } from "../../../lib/papers/index.js";

export async function onRequestGet({ request, env, data }) {
  const parsed = parsePaperId(new URL(request.url).searchParams.get("id"));
  if (!parsed) return json({ error: "Unknown paper id." }, 400);
  const paper = await resolve(parsed, env);
  if (!paper) return json({ error: "We couldn't find this paper in any source." }, 404);

  const saved = await env.DB.prepare("SELECT 1 FROM bookmarks WHERE user_id = ? AND paper_id = ?").bind(data.user.id, paper.id).first();
  const { results: inCollections } = await env.DB.prepare(
    "SELECT cp.collection_id FROM collection_papers cp JOIN collections c ON c.id = cp.collection_id WHERE c.user_id = ? AND cp.paper_id = ?"
  ).bind(data.user.id, paper.id).all();

  // The browser only needs to know which full-text options exist, not to fetch them directly
  const { timings, ...publicPaper } = paper;
  return json({ paper: publicPaper, saved: !!saved, collections: inCollections.map((r) => r.collection_id) }, 200, timings ? { "Server-Timing": timings } : {});
}
