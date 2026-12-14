// For the consent page: which app is asking, and whether its return address is one it registered
import { json } from "../../../lib/auth.js";
import { getClient } from "../../../lib/agents.js";

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  const client = await getClient(env, q.get("client_id"));
  if (!client || !client.redirectUris.includes(q.get("redirect_uri") || "")) return json({ error: "This connection request isn't valid. Start again from the app." }, 400);
  return json({ name: client.name, redirectHost: new URL(q.get("redirect_uri")).host });
}
