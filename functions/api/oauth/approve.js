// The person approves (or declines) an app's request to use their Kowari account
import { json, readJson } from "../../../lib/auth.js";
import { getClient, createCode } from "../../../lib/agents.js";

export async function onRequestPost({ request, env, data }) {
  const body = (await readJson(request)) || {};
  const client = await getClient(env, body.client_id);
  if (!client || !client.redirectUris.includes(body.redirect_uri)) return json({ error: "This connection request isn't valid. Start again from the app." }, 400);
  const to = new URL(body.redirect_uri);
  if (body.state) to.searchParams.set("state", String(body.state));
  if (!body.approve) {
    to.searchParams.set("error", "access_denied");
    return json({ redirect: to.toString() });
  }
  if (typeof body.code_challenge !== "string" || body.code_challenge.length < 43) return json({ error: "The app didn't send a valid PKCE challenge." }, 400);
  const code = await createCode(env, { clientId: client.id, userId: data.user.id, redirectUri: body.redirect_uri, codeChallenge: body.code_challenge });
  to.searchParams.set("code", code);
  to.searchParams.set("iss", new URL(request.url).origin);
  return json({ redirect: to.toString() });
}
