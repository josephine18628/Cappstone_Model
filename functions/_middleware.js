// Guards the app pages and rejects cross-site writes to the API.
// Only runs on the paths listed in src/_routes.json.
import { json, getSessionUser } from "../lib/auth.js";
import { isAdmin } from "../lib/admin.js";
import { wellKnown } from "../lib/oauth-meta.js";
import { gateFor, featuresFor, FEATURE_NAMES } from "../lib/features.js";
import { resolveSecrets } from "../lib/secrets.js";

// Feature gating: is the feature behind this path switched on for this person?
async function blocked(env, user, path) {
  const feature = gateFor(path);
  if (!feature || !user) return null;
  const features = await featuresFor(env, user);
  return features[feature] ? null : feature;
}

// Record activity for the admin dashboard, at most every 10 minutes per person, off the request's critical path
function touch(env, user, waitUntil) {
  if (!user || (user.last_seen_at && Date.now() - user.last_seen_at < 10 * 60 * 1000)) return;
  const update = env.DB.prepare("UPDATE users SET last_seen_at = ? WHERE id = ?").bind(Date.now(), user.id).run().catch(() => {});
  if (waitUntil) waitUntil(update);
}

const APP_PAGES = ["/dashboard", "/research", "/paper", "/reader", "/library", "/datasets", "/dataset", "/team", "/projects", "/milestones", "/settings", "/documents", "/doc", "/doc-print", "/file", "/onboarding", "/resources", "/diagram", "/ideas", "/project", "/admin", "/form-builder", "/form", "/connect", "/tex", "/sheet", "/agents"];
const PROTECTED = new Set(APP_PAGES.flatMap((p) => [p, `${p}.html`]));
// API routes that need a signed-in user; handlers read it from data.user
const PRIVATE_API = ["/api/papers/", "/api/datasets/", "/api/library/", "/api/library", "/api/team", "/api/projects", "/api/milestones", "/api/account", "/api/documents", "/api/files", "/api/schools", "/api/onboarding", "/api/diagrams", "/api/ideas", "/api/voice", "/api/admin", "/api/forms", "/api/oauth", "/api/tasks", "/api/messages", "/api/notes", "/api/reviews", "/api/review-tags", "/api/github"];
const GUEST_ONLY = new Set(["/login", "/login.html", "/signup", "/signup.html"]);
// Accounts live on the custom domain; Turnstile only accepts tokens issued there
const CANONICAL_HOST = "kowari.visiostudioworks.com";
const PAGES_HOST = "kowari.pages.dev";

export async function onRequest({ request, env, next, data, waitUntil }) {
  // Secrets as plain text at their expected names (Secrets Store bindings, other capitalisations)
  await resolveSecrets(env);
  const url = new URL(request.url);
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/$/, "") : url.pathname;

  // OAuth discovery for MCP clients
  if (path.startsWith("/.well-known/")) {
    const found = wellKnown(url);
    if (found) return found;
  }

  if (path.startsWith("/api/") && request.method !== "GET" && request.method !== "HEAD") {
    if (request.headers.get("Origin") !== url.origin) return json({ error: "Cross-site request blocked." }, 403);
  }

  if (PRIVATE_API.some((prefix) => path === prefix || path.startsWith(prefix))) {
    data.user = await getSessionUser(request, env);
    if (!data.user) return json({ error: "Please log in again." }, 401);
    touch(env, data.user, waitUntil);
    const off = await blocked(env, data.user, path);
    if (off) return json({ error: `${FEATURE_NAMES[off]} isn't available on your account yet.`, feature: off }, 403);
    return next();
  }

  const isProtected = PROTECTED.has(path);
  if (url.hostname === PAGES_HOST && (isProtected || GUEST_ONLY.has(path))) {
    return Response.redirect(`https://${CANONICAL_HOST}${url.pathname}${url.search}`, 302);
  }
  if (isProtected || GUEST_ONLY.has(path)) {
    const user = await getSessionUser(request, env);
    // Signed out: log in first, then come back here (e.g. to approve an app's connection)
    if (isProtected && !user) {
      const back = `${url.pathname}${url.search}`;
      return Response.redirect(new URL(back === "/dashboard" ? "/login" : `/login?next=${encodeURIComponent(back)}`, url).toString(), 302);
    }
    if (!isProtected && user) return Response.redirect(new URL("/dashboard", url).toString(), 302);
    // New accounts answer a few questions before using the app; their destination is kept
    const onboarding = path === "/onboarding" || path === "/onboarding.html";
    if (user && !user.onboarded_at && !onboarding) {
      const next = `${url.pathname}${url.search}`;
      return Response.redirect(new URL(`/onboarding${next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`, url).toString(), 302);
    }
    if (user && user.onboarded_at && onboarding) return Response.redirect(new URL("/dashboard", url).toString(), 302);
    // The admin area is only for people listed in ADMIN_EMAILS
    if (user && ["/admin", "/admin.html", "/form-builder", "/form-builder.html"].includes(path) && !isAdmin(env, user)) return Response.redirect(new URL("/dashboard", url).toString(), 302);
    touch(env, user, waitUntil);
    const off = isProtected && user && user.onboarded_at ? await blocked(env, user, path) : null;
    if (off) return Response.redirect(new URL(`/dashboard?unavailable=${off}`, url).toString(), 302);
  }

  const response = await next();
  if (!isProtected) return response;
  const privateResponse = new Response(response.body, response);
  privateResponse.headers.set("Cache-Control", "private, no-store");
  return privateResponse;
}
