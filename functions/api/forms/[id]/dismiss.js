// "Not now": stop showing a form on my dashboard (the link still works)
import { json } from "../../../../lib/auth.js";

export async function onRequestPost({ env, data, params }) {
  const form = await env.DB.prepare("SELECT id FROM forms WHERE id = ?").bind(params.id).first();
  if (!form) return json({ error: "Form not found." }, 404);
  await env.DB.prepare("INSERT OR IGNORE INTO form_dismissals (form_id, user_id, dismissed_at) VALUES (?, ?, ?)").bind(form.id, data.user.id, Date.now()).run();
  return json({ ok: true });
}
