// Server-side Turnstile check. Fails closed on any error.
const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function verifyTurnstile(request, env, token, expectedAction) {
  const expectedHostnames = new Set(
    (env.TURNSTILE_HOSTNAMES || "").split(",").map((h) => h.trim()).filter(Boolean)
  );
  if (typeof token !== "string" || !token || token.length > 2048 || !env.TURNSTILE_SECRET || expectedHostnames.size === 0) {
    return false;
  }

  try {
    const res = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({
        secret: env.TURNSTILE_SECRET,
        response: token,
        remoteip: request.headers.get("CF-Connecting-IP") || "",
      }),
    });
    if (!res.ok) return false;
    const result = await res.json();
    return result.success === true && result.action === expectedAction && expectedHostnames.has(result.hostname);
  } catch {
    return false;
  }
}
