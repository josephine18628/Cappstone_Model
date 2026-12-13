// Sign out everywhere except this browser
import { json } from "../../../lib/auth.js";

export async function onRequestDelete({ env, data }) {
  const { meta } = await env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND id != ?").bind(data.user.id, data.user.session_id).run();
  return json({ ok: true, signedOut: meta?.changes ?? 0 });
}
