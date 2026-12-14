// Start connecting GitHub: off to GitHub's sign-in, then back to ?return= (a Kowari path)
import { json } from "../../../lib/auth.js";
import { startSignIn } from "../../../lib/github-app.js";

export async function onRequestGet({ request, env, data }) {
  const url = new URL(request.url);
  try {
    return Response.redirect(await startSignIn(env, data.user.id, url.origin, url.searchParams.get("return")), 302);
  } catch (err) {
    return json({ error: err.message }, err.status || 500);
  }
}
