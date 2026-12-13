import { json } from "../../../lib/auth.js";
import { searchDatasets } from "../../../lib/datasets/index.js";

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") || "").trim().slice(0, 200);
  if (q.length < 2) return json({ error: "Type at least 2 characters to search." }, 400);
  const wanted = (url.searchParams.get("sources") || "").split(",").map((s) => s.trim()).filter(Boolean);
  return json({ query: q, ...(await searchDatasets(q, wanted, env)) });
}
