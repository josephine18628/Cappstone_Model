// Admin: a form's results: per-question summary and every response, or ?format=csv to download them
import { json } from "../../../../../lib/auth.js";
import { notAdmin } from "../../../../../lib/admin.js";
import { parseForm, summarize, toCsv, countAudience } from "../../../../../lib/forms.js";

export async function onRequestGet({ request, env, data, params }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  const row = await env.DB.prepare("SELECT * FROM forms WHERE id = ?").bind(params.id).first();
  if (!row) return json({ error: "Form not found." }, 404);
  const form = parseForm(row);
  const { results } = await env.DB.prepare(
    `SELECT r.id, r.answers, r.created_at, u.id AS user_id, u.name, u.email, p.role, s.name AS school
     FROM form_responses r JOIN users u ON u.id = r.user_id LEFT JOIN user_profiles p ON p.user_id = u.id LEFT JOIN schools s ON s.id = p.school_id
     WHERE r.form_id = ? ORDER BY r.created_at DESC`,
  ).bind(form.id).all();
  const responses = results.map((r) => ({ id: r.id, userId: r.user_id, name: r.name, email: r.email, role: r.role, school: r.school, createdAt: r.created_at, answers: JSON.parse(r.answers) }));
  if (new URL(request.url).searchParams.get("format") === "csv") {
    const name = `${form.title.replace(/[^\w\- ]+/g, "").trim() || "form"} responses.csv`;
    return new Response("﻿" + toCsv(form.blocks, responses), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, "Cache-Control": "private, no-store" },
    });
  }
  return json({ form, reach: await countAudience(env, form.audience), summary: summarize(form.blocks, responses), responses });
}
