// My GitHub connection: who I am on GitHub, whether the Kowari app is installed, and where to install it.
// DELETE disconnects (revokes Kowari's access on GitHub and forgets the tokens).
import { json } from "../../../lib/auth.js";
import { account, userToken, installations, disconnect, appMissing, installUrl } from "../../../lib/github-app.js";

export async function onRequestGet({ env, data }) {
  const missing = appMissing(env);
  if (missing.length) return json({ available: false, connected: false });
  const acct = await account(env, data.user.id);
  if (!acct) return json({ available: true, connected: false, installUrl: installUrl(env) });
  let installs = null;
  let problem = null;
  try {
    const token = await userToken(env, data.user.id);
    if (!token) return json({ available: true, connected: false, installUrl: installUrl(env) });
    installs = await installations(token);
  } catch (err) {
    problem = err.message;
  }
  return json({
    available: true, connected: true, login: acct.login, name: acct.name, avatar: acct.avatar_url, connectedAt: acct.created_at,
    installed: installs ? installs.length > 0 : null, installations: installs || [], installUrl: installUrl(env), problem,
  });
}

export async function onRequestDelete({ env, data }) {
  await disconnect(env, data.user.id);
  return json({ ok: true });
}
