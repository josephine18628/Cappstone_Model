// School search for onboarding, and adding a school that isn't listed yet
import { json, readJson } from "../../../lib/auth.js";
import { LIMITS, retryAfter, recordAttempt, tooManyRequests } from "../../../lib/ratelimit.js";
import { schoolKey, cleanName, shapeSchool } from "../../../lib/profile.js";

// ?q=ash&country=GH: names that start with the query first, then the user's country, then shorter names
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const q = schoolKey(url.searchParams.get("q")).slice(0, 80);
  const country = (url.searchParams.get("country") || "").toUpperCase().slice(0, 2);
  if (q.length < 2) return json({ schools: [] });
  const escaped = q.replace(/[\\%_]/g, (c) => `\\${c}`);
  const { results } = await env.DB.prepare(
    `SELECT * FROM schools WHERE name_key LIKE ?1 ESCAPE '\\'
     ORDER BY (name_key LIKE ?2 ESCAPE '\\') DESC, (country_code = ?3) DESC, length(name) LIMIT 15`
  ).bind(`%${escaped}%`, `${escaped}%`, country).all();
  return json({ schools: results.map(shapeSchool) });
}

// { name, countryCode }: reuses an existing entry with the same name in that country
export async function onRequestPost({ request, env, data }) {
  const body = (await readJson(request)) || {};
  const name = cleanName(body.name).slice(0, 150);
  if (name.length < 3) return json({ error: "Type your school's full name." }, 400);
  const countryCode = String(body.countryCode || "").toUpperCase();
  const country = countryCode ? await env.DB.prepare("SELECT country FROM schools WHERE country_code = ? LIMIT 1").bind(countryCode).first() : null;
  if (countryCode && !country) return json({ error: "Choose a country from the list." }, 400);

  const existing = await env.DB.prepare("SELECT * FROM schools WHERE name_key = ? AND country_code IS ?").bind(schoolKey(name), countryCode || null).first();
  if (existing) return json({ school: shapeSchool(existing) });

  const wait = await retryAfter(env, LIMITS.schoolAdd, data.user.id);
  if (wait) return tooManyRequests(wait, "You've added several schools today.");
  await recordAttempt(env, LIMITS.schoolAdd, data.user.id);
  const row = await env.DB.prepare(
    "INSERT INTO schools (name, name_key, country, country_code, source, created_by, created_at) VALUES (?, ?, ?, ?, 'user', ?, ?) RETURNING *"
  ).bind(name, schoolKey(name), country ? country.country : null, countryCode || null, data.user.id, Date.now()).first();
  return json({ school: shapeSchool(row) }, 201);
}
