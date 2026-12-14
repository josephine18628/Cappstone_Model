// One form for the person answering it, and their answers
import { json, readJson } from "../../../../lib/auth.js";
import { isAdmin } from "../../../../lib/admin.js";
import { parseForm, publicForm, audienceFits, validateAnswers } from "../../../../lib/forms.js";

// Someone it's meant for, or an admin previewing it
async function reachable(env, id, user) {
  const row = await env.DB.prepare("SELECT * FROM forms WHERE id = ?").bind(id).first();
  if (!row) return null;
  const form = parseForm(row);
  const admin = isAdmin(env, user);
  if (form.status === "draft" && !admin) return null;
  const profile = await env.DB.prepare("SELECT role, school_id FROM user_profiles WHERE user_id = ?").bind(user.id).first();
  if (!admin && !audienceFits(form.audience, profile)) return null;
  return { form, admin };
}

export async function onRequestGet({ env, data, params }) {
  const found = await reachable(env, params.id, data.user);
  if (!found) return json({ error: "This form isn't available." }, 404);
  const mine = await env.DB.prepare("SELECT created_at FROM form_responses WHERE form_id = ? AND user_id = ?").bind(found.form.id, data.user.id).first();
  return json({ form: publicForm(found.form), answeredAt: mine ? mine.created_at : null, preview: found.admin && found.form.status !== "live" });
}

export async function onRequestPost({ request, env, data, params }) {
  const found = await reachable(env, params.id, data.user);
  if (!found) return json({ error: "This form isn't available." }, 404);
  if (found.form.status !== "live") return json({ error: found.form.status === "closed" ? "This form has closed." : "This form isn't open yet." }, 409);
  const body = (await readJson(request)) || {};
  const result = validateAnswers(found.form.blocks, body.answers);
  if (result.errors) return json({ error: "Some answers need another look.", errors: result.errors }, 400);
  try {
    await env.DB.prepare("INSERT INTO form_responses (id, form_id, user_id, answers, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), found.form.id, data.user.id, JSON.stringify(result.answers), Date.now()).run();
  } catch {
    return json({ error: "You've already answered this form." }, 409);
  }
  return json({ ok: true, thankYou: found.form.settings.thankYou }, 201);
}
