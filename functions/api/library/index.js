import { json } from "../../../lib/auth.js";

export async function onRequestGet({ env, data }) {
  const userId = data.user.id;
  const [bookmarks, collections, links] = await env.DB.batch([
    env.DB.prepare("SELECT b.paper_id, b.created_at, p.data FROM bookmarks b JOIN papers p ON p.id = b.paper_id WHERE b.user_id = ? ORDER BY b.created_at DESC").bind(userId),
    env.DB.prepare("SELECT id, name, description, created_at FROM collections WHERE user_id = ? ORDER BY created_at").bind(userId),
    env.DB.prepare("SELECT cp.collection_id, cp.paper_id FROM collection_papers cp JOIN collections c ON c.id = cp.collection_id WHERE c.user_id = ?").bind(userId),
  ]);

  const byPaper = {};
  for (const link of links.results) (byPaper[link.paper_id] ||= []).push(link.collection_id);
  const counts = {};
  for (const link of links.results) counts[link.collection_id] = (counts[link.collection_id] || 0) + 1;

  return json({
    bookmarks: bookmarks.results.map((b) => ({ paper: JSON.parse(b.data), savedAt: b.created_at, collections: byPaper[b.paper_id] || [] })),
    collections: collections.results.map((c) => ({ ...c, count: counts[c.id] || 0 })),
  });
}
