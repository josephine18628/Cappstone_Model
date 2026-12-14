// Admin: send a form live (optionally emailing everyone it's for), close it, or take it back to draft
import { json, readJson } from "../../../../../lib/auth.js";
import { notAdmin } from "../../../../../lib/admin.js";
import { parseForm, cleanAudience, audienceWhere, isQuestion } from "../../../../../lib/forms.js";
import { sendFormEmail, APP_ORIGIN } from "../../../../../lib/team.js";

const MAX_EMAILS = 2000;

export async function onRequestPost({ request, env, data, params, waitUntil }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  const row = await env.DB.prepare("SELECT * FROM forms WHERE id = ?").bind(params.id).first();
  if (!row) return json({ error: "Form not found." }, 404);
  const form = parseForm(row);
  const body = (await readJson(request)) || {};
  const status = ["live", "closed", "draft"].includes(body.status) ? body.status : null;
  if (!status) return json({ error: "Choose live, closed or draft." }, 400);
  if (status === "live" && !form.blocks.some(isQuestion)) return json({ error: "Add at least one question before publishing." }, 400);
  const audience = body.audience !== undefined ? cleanAudience(body.audience) : form.audience;
  const now = Date.now();
  await env.DB.prepare(
    `UPDATE forms SET status = ?, audience = ?, updated_at = ?, published_at = CASE WHEN ? = 'live' THEN COALESCE(published_at, ?) ELSE published_at END,
       closed_at = CASE WHEN ? = 'closed' THEN ? ELSE NULL END WHERE id = ?`,
  ).bind(status, JSON.stringify(audience), now, status, now, status, now, form.id).run();

  // Email everyone it's for who hasn't answered yet (once per publish), in the background
  let emailing = 0;
  if (status === "live" && body.email) {
    const { where, args } = audienceWhere(audience);
    const { results } = await env.DB.prepare(
      `SELECT u.name, u.email FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE ${where} AND NOT EXISTS (SELECT 1 FROM form_responses r WHERE r.form_id = ? AND r.user_id = u.id) LIMIT ${MAX_EMAILS}`,
    ).bind(...args, form.id).all();
    emailing = results.length;
    const link = `${APP_ORIGIN}/form?id=${encodeURIComponent(form.id)}`;
    const send = (async () => {
      for (let i = 0; i < results.length; i += 10) {
        await Promise.all(results.slice(i, i + 10).map((u) => sendFormEmail(env, { to: u.email, name: u.name.split(/\s+/)[0], title: form.title, description: form.description, link })));
      }
      await env.DB.prepare("UPDATE forms SET emailed_at = ? WHERE id = ?").bind(Date.now(), form.id).run();
    })();
    if (waitUntil) waitUntil(send);
    else await send;
  }
  return json({ ok: true, status, emailing });
}
