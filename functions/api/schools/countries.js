// Countries for the onboarding picker, with the visitor's country (from Cloudflare) suggested
import { json } from "../../../lib/auth.js";

export async function onRequestGet({ request, env }) {
  const { results } = await env.DB.prepare(
    "SELECT country_code AS code, MIN(country) AS name FROM schools WHERE country_code IS NOT NULL GROUP BY country_code ORDER BY name"
  ).all();
  const guess = String(request.cf?.country || "").toUpperCase();
  return json({ countries: results, suggested: results.some((c) => c.code === guess) ? guess : null });
}
