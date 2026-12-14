// GitHub sends the person back here after signing in (and after installing the app, when GitHub asks them to
// authorize during installation). Back to where they started, with ?github=connected or ?github=error.
import { finishSignIn, safeReturn } from "../../../lib/github-app.js";

const back = (origin, path, params) => {
  const u = new URL(safeReturn(path), origin);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return Response.redirect(u.toString(), 302);
};

export async function onRequestGet({ request, env, data }) {
  const url = new URL(request.url);
  const q = url.searchParams;
  // Installed or updated without the sign-in step (no state): nothing to exchange
  if (!q.get("state") && q.get("installation_id")) return back(url.origin, "/settings#github", { github: "installed" });
  if (q.get("error")) return back(url.origin, "/settings#github", { github: "error", reason: q.get("error_description") || q.get("error") });
  try {
    const { returnTo } = await finishSignIn(env, data.user.id, url.origin, { code: q.get("code"), state: q.get("state") });
    return back(url.origin, returnTo, { github: "connected" });
  } catch (err) {
    return back(url.origin, "/settings#github", { github: "error", reason: err.message });
  }
}
