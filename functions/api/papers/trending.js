import { json } from "../../../lib/auth.js";
import { trending } from "../../../lib/papers/index.js";

export async function onRequestGet() {
  try {
    return json({ results: await trending(12) });
  } catch {
    return json({ results: [], error: "Trending papers are unavailable right now." });
  }
}
