// Repositories I can give Kowari access to (where the Kowari app is installed), most recently pushed first
import { json } from "../../../lib/auth.js";
import { userToken, listRepos } from "../../../lib/github-app.js";
import { repoError } from "../../../lib/project-repo.js";

export async function onRequestGet({ env, data }) {
  try {
    const token = await userToken(env, data.user.id);
    if (!token) return json({ error: "Connect your GitHub account first.", code: "not_connected" }, 401);
    return json({ repos: await listRepos(token) });
  } catch (err) {
    return repoError(err, json);
  }
}
