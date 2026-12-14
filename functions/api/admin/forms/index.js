// Admin: all feedback forms with their reach and responses; create a new one
import { json, readJson } from "../../../../lib/auth.js";
import { notAdmin } from "../../../../lib/admin.js";
import { parseForm, countAudience, isQuestion } from "../../../../lib/forms.js";

const STARTER = () => [
  { id: crypto.randomUUID().slice(0, 8), type: "rating", label: "How useful is Kowari for your capstone so far?", help: "", required: true, max: 5 },
  { id: crypto.randomUUID().slice(0, 8), type: "long", label: "What should we improve first?", help: "", required: false, placeholder: "" },
];

export async function onRequestGet({ env, data }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  const { results } = await env.DB.prepare(
    `SELECT f.*, (SELECT COUNT(*) FROM form_responses r WHERE r.form_id = f.id) AS responses,
       (SELECT MAX(created_at) FROM form_responses r WHERE r.form_id = f.id) AS last_response
     FROM forms f ORDER BY f.updated_at DESC`,
  ).all();
  const forms = await Promise.all(results.map(async (row) => {
    const f = parseForm(row);
    return {
      id: f.id, title: f.title, status: f.status, audience: f.audience, questions: f.blocks.filter(isQuestion).length,
      responses: row.responses, lastResponse: row.last_response, reach: await countAudience(env, f.audience),
      updatedAt: f.updatedAt, publishedAt: f.publishedAt,
    };
  }));
  return json({ forms });
}

export async function onRequestPost({ request, env, data }) {
  const denied = notAdmin(env, data.user);
  if (denied) return denied;
  const body = (await readJson(request)) || {};
  const now = Date.now();
  const id = crypto.randomUUID();
  const title = typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 200) : "Untitled form";
  await env.DB.prepare("INSERT INTO forms (id, title, blocks, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, title, JSON.stringify(body.blank ? [] : STARTER()), data.user.id, now, now).run();
  return json({ id }, 201);
}
