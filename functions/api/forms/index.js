// Forms waiting for me: live, meant for someone like me, not answered and not put off
import { json } from "../../../lib/auth.js";
import { parseForm, audienceFits, isQuestion } from "../../../lib/forms.js";

export async function onRequestGet({ env, data }) {
  const me = data.user;
  const profile = await env.DB.prepare("SELECT role, school_id FROM user_profiles WHERE user_id = ?").bind(me.id).first();
  const { results } = await env.DB.prepare(
    `SELECT f.* FROM forms f WHERE f.status = 'live'
       AND NOT EXISTS (SELECT 1 FROM form_responses r WHERE r.form_id = f.id AND r.user_id = ?1)
       AND NOT EXISTS (SELECT 1 FROM form_dismissals d WHERE d.form_id = f.id AND d.user_id = ?1)
     ORDER BY f.published_at DESC LIMIT 20`,
  ).bind(me.id).all();
  const forms = results.map(parseForm).filter((f) => audienceFits(f.audience, profile))
    .map((f) => ({ id: f.id, title: f.title, description: f.description, questions: f.blocks.filter(isQuestion).length, publishedAt: f.publishedAt }));
  return json({ forms });
}
