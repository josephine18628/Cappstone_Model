// Profile pictures, served from Kowari: fetched from DiceBear (https://www.dicebear.com) once and cached at
// the edge, so pages with many people (admin, teams, messages) load them quickly and reliably.
import { AVATAR_STYLES } from "../../../lib/auth.js";

const BG = "b6e3f4,c0aede,d1d4f9,ffd5dc,ffdfbf,c3f53c";

export async function onRequestGet({ request, params, waitUntil }) {
  const style = String(params.style || "");
  const seed = String(params.seed || "").replace(/\.svg$/, "");
  if (!AVATAR_STYLES.includes(style) || !seed || seed.length > 120) return new Response("Not found", { status: 404 });
  const cache = caches.default;
  const key = new Request(new URL(`/avatars/${style}/${encodeURIComponent(seed)}.svg`, request.url).toString());
  const hit = await cache.match(key);
  if (hit) return hit;
  let res;
  try {
    res = await fetch(`https://api.dicebear.com/9.x/${style}/svg?seed=${encodeURIComponent(seed)}&backgroundColor=${BG}`, { signal: AbortSignal.timeout(8000), cf: { cacheTtl: 86400 * 30, cacheEverything: true } });
  } catch {
    return new Response("Avatar service unavailable", { status: 502 });
  }
  if (!res.ok || !(res.headers.get("Content-Type") || "").includes("svg")) return new Response("Avatar service unavailable", { status: 502 });
  const out = new Response(await res.text(), {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=2592000, immutable",
      "X-Content-Type-Options": "nosniff",
      // Shown with <img>, but keep it inert if opened directly
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
    },
  });
  waitUntil(cache.put(key, out.clone()));
  return out;
}
