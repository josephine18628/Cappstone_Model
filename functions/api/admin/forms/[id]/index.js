// Admin: one form. The builder autosaves through PATCH; publishing and closing go through ./publish
import { json, readJson } from "../../../../../lib/auth.js";
import { notAdmin } from "../../../../../lib/admin.js";
import { parseForm, cleanBlocks, cleanSettings, cleanAudience, countAudience } from "../../../../../lib/forms.js";

async function load(env, id) {
  const row = await env.DB.prepare("SELECT * FROM forms WHERE id = ?").bind(id).first();
  return row ? parseForm(row) : null;
}

export async function onRequestGet({ env, data, params }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  const form = await load(env, params.id);
  if (!form) return json({ error: "Form not found." }, 404);
  const responses = (await env.DB.prepare("SELECT COUNT(*) AS n FROM form_responses WHERE form_id = ?").bind(form.id).first()).n;
  return json({ form, responses, reach: await countAudience(env, form.audience) });
}

export async function onRequestPatch({ request, env, data, params }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  const form = await load(env, params.id);
  if (!form) return json({ error: "Form not found." }, 404);
  const body = (await readJson(request)) || {};
  const sets = [];
  const values = [];
  if (typeof body.title === "string") { sets.push("title = ?"); values.push(body.title.trim().slice(0, 200) || "Untitled form"); }
  if (typeof body.description === "string") { sets.push("description = ?"); values.push(body.description.slice(0, 2000)); }
  if (body.blocks !== undefined) { sets.push("blocks = ?"); values.push(JSON.stringify(cleanBlocks(body.blocks))); }
  if (body.settings !== undefined) { sets.push("settings = ?"); values.push(JSON.stringify(cleanSettings(body.settings))); }
  let audience = form.audience;
  if (body.audience !== undefined) { audience = cleanAudience(body.audience); sets.push("audience = ?"); values.push(JSON.stringify(audience)); }
  if (!sets.length) return json({ error: "Nothing to save." }, 400);
  sets.push("updated_at = ?");
  values.push(Date.now());
  await env.DB.prepare(`UPDATE forms SET ${sets.join(", ")} WHERE id = ?`).bind(...values, form.id).run();
  return json({ ok: true, form: await load(env, form.id), reach: await countAudience(env, audience) });
}

export async function onRequestDelete({ env, data, params }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  const res = await env.DB.prepare("DELETE FROM forms WHERE id = ?").bind(params.id).run();
  if (!res.meta.changes) return json({ error: "Form not found." }, 404);
  return json({ ok: true });
}
