// Admin access: people whose account email is listed in ADMIN_EMAILS (comma-separated) can open /admin.
import { json } from "./auth.js";

export function isAdmin(env, user) {
  if (!user || !user.email) return false;
  const list = String(env.ADMIN_EMAILS || "").toLowerCase().split(",").map((e) => e.trim()).filter(Boolean);
  return list.includes(String(user.email).toLowerCase());
}

// For admin API handlers: returns a 404 response for everyone else (the admin area isn't advertised)
export const notAdmin = (env, user) => (isAdmin(env, user) ? null : json({ error: "Not found." }, 404));

// Range filter shared by the admin endpoints: ?days=7|30|90|365
export function rangeFrom(url) {
  const days = [7, 30, 90, 365].includes(Number(url.searchParams.get("days"))) ? Number(url.searchParams.get("days")) : 30;
  const end = Date.now();
  return { days, since: end - days * 86400000, end };
}
