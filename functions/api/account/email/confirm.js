// Finish an email change from the link sent to the new address (must be signed in to the same account)
import { json, readJson, sha256 } from "../../../../lib/auth.js";

export async function onRequestPost({ request, env, data }) {
  const body = (await readJson(request)) || {};
  if (typeof body.token !== "string" || body.token.length < 20 || body.token.length > 100) return json({ error: "Invalid confirmation link." }, 400);
  const change = await env.DB.prepare("SELECT * FROM email_changes WHERE token_hash = ?").bind(await sha256(body.token)).first();
  if (!change || change.expires_at <= Date.now()) return json({ error: "This confirmation link has expired. Request the change again from Settings." }, 410);
  if (change.user_id !== data.user.id) return json({ error: "Log in to the account that asked for this change, then open the link again." }, 403);
  const taken = await env.DB.prepare("SELECT 1 FROM users WHERE email = ? AND id != ?").bind(change.new_email, data.user.id).first();
  if (taken) return json({ error: "Another account now uses that email." }, 409);

  // Project assignments are stored by email, so move them to the new address
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET email = ? WHERE id = ?").bind(change.new_email, data.user.id),
    env.DB.prepare("UPDATE OR IGNORE project_members SET email = ? WHERE email = ?").bind(change.new_email, data.user.email),
    env.DB.prepare("UPDATE milestones SET assignee_email = ? WHERE assignee_email = ?").bind(change.new_email, data.user.email),
    env.DB.prepare("DELETE FROM email_changes WHERE user_id = ?").bind(data.user.id),
  ]);
  return json({ ok: true, email: change.new_email });
}
