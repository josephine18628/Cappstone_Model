// Accept an invite from the emailed link. Holding the secret link is the proof, so the signed-in
// account may use a different email than the one invited (assignments move to that account).
import { json, readJson, sha256 } from "../../../lib/auth.js";
import { acceptInvite } from "../../../lib/team.js";

export async function onRequestPost({ request, env, data }) {
  const body = (await readJson(request)) || {};
  if (typeof body.token !== "string" || body.token.length < 20 || body.token.length > 100) return json({ error: "Invalid invite link." }, 400);
  const invite = await env.DB.prepare("SELECT * FROM invites WHERE token_hash = ?").bind(await sha256(body.token)).first();
  if (!invite || invite.status === "revoked") return json({ error: "This invite link is no longer valid." }, 404);
  if (invite.owner_id === data.user.id) return json({ error: "This is an invite you sent." }, 400);
  if (invite.status === "accepted") {
    if (invite.accepted_by === data.user.id) return json({ ok: true, ownerId: invite.owner_id, already: true });
    return json({ error: "This invite has already been used. Ask for a new one." }, 410);
  }
  if (invite.status !== "pending" || invite.expires_at <= Date.now()) return json({ error: "This invite has expired. Ask for a new one." }, 410);
  await acceptInvite(env, invite, data.user);
  return json({ ok: true, ownerId: invite.owner_id });
}
