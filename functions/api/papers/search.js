import { json } from "../../../lib/auth.js";
import { search, SOURCES } from "../../../lib/papers/index.js";

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") || "").trim().slice(0, 300);
  if (q.length < 2) return json({ error: "Type at least 2 characters to search." }, 400);
  const wanted = (url.searchParams.get("sources") || "").split(",").map((s) => s.trim()).filter(Boolean);
  const { results, status } = await search(q, wanted, env);
  const labels = Object.fromEntries(Object.entries(SOURCES).map(([k, v]) => [k, v.label]));
  return json({ query: q, results, status, labels });
}
