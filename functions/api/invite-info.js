// Public: who sent an invite link, so the invite page can greet someone who isn't signed in yet
import { json, sha256 } from "../../lib/auth.js";

export async function onRequestGet({ request, env }) {
  const token = new URL(request.url).searchParams.get("token") || "";
  if (token.length < 20 || token.length > 100) return json({ error: "Invalid invite link." }, 400);
  const invite = await env.DB.prepare("SELECT i.status, i.expires_at, i.email, u.name FROM invites i JOIN users u ON u.id = i.owner_id WHERE i.token_hash = ?").bind(await sha256(token)).first();
  if (!invite || invite.status === "revoked") return json({ error: "This invite link is no longer valid." }, 404);
  const expired = invite.status === "pending" && invite.expires_at <= Date.now();
  // Mask the address: enough to recognise it, not enough to harvest it
  const [local, domain] = invite.email.split("@");
  return json({ inviter: invite.name, email: `${local.slice(0, 2)}${"•".repeat(Math.max(1, local.length - 2))}@${domain}`, status: expired ? "expired" : invite.status });
}
