// Live preview while editing: render { type, source } with Kroki
import { json, readJson } from "../../../lib/auth.js";
import { render } from "../../../lib/diagrams.js";
import { LIMITS, retryAfter, recordAttempt, tooManyRequests } from "../../../lib/ratelimit.js";

// Kroki's public service is shared, so previews are limited per person
export async function onRequestPost({ request, env, data }) {
  const wait = await retryAfter(env, LIMITS.diagramRender, data.user.id);
  if (wait) return tooManyRequests(wait, "You've drawn a lot of previews.");
  await recordAttempt(env, LIMITS.diagramRender, data.user.id);
  const body = (await readJson(request)) || {};
  const result = await render(String(body.type || ""), typeof body.source === "string" ? body.source : "");
  if (result.error) return json({ error: result.error, syntax: Boolean(result.syntax) }, result.syntax ? 422 : 400);
  return json({ svg: result.svg });
}
