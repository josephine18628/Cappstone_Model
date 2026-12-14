// Compile a LaTeX project to PDF. The editor sends the project's files; identical compiles are served
// from the cache, so collaborators who haven't changed anything get the PDF at once.
import { json, readJson, sha256 } from "../../../../lib/auth.js";
import { documentAccess } from "../../../../lib/documents.js";
import { buildRequest, parseLog, COMPILE_URL } from "../../../../lib/latex.js";
import { LIMITS, retryAfter, recordAttempt, tooManyRequests } from "../../../../lib/ratelimit.js";
import { cacheKey } from "../../../../lib/papers/util.js";

// LaTeX reports a missing package or file on the line *after* the one that asked for it; point at the
// \usepackage / \input line instead, which is what the student needs to fix
function pointAtSource(errors, files) {
  return errors.map((e) => {
    const m = /File [`'](.+?)(?:\.(?:sty|tex|cls))?' not found/.exec(e.message);
    const f = m && files.find((x) => x.path === e.file && typeof x.content === "string");
    if (!f) return e;
    const i = f.content.split("\n").findIndex((line) => !/^\s*%/.test(line) && line.includes(`{${m[1]}`));
    return i > -1 ? { ...e, line: i + 1 } : e;
  });
}

export async function onRequestPost({ request, env, data, params, waitUntil }) {
  const access = await documentAccess(env, params.id, data.user);
  if (!access) return json({ error: "Document not found." }, 404);
  if (!String(access.doc.template).startsWith("latex-")) return json({ error: "This isn't a LaTeX document." }, 400);
  const input = (await readJson(request)) || {};
  const built = buildRequest(input);
  if (built.error) return json({ error: built.error }, 400);
  const main = String(input.main || "main.tex");
  const body = JSON.stringify(built.body);
  const key = cacheKey(`latex/${await sha256(body)}.pdf`);
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const hit = cache && (await cache.match(key));
  if (hit) return new Response(hit.body, { headers: { "Content-Type": "application/pdf", "Cache-Control": "private, no-store", "X-Kowari-Cache": "hit" } });

  const wait = await retryAfter(env, LIMITS.latexCompile, data.user.id);
  if (wait) return tooManyRequests(wait, "That's a lot of compiles in an hour.");
  await recordAttempt(env, LIMITS.latexCompile, data.user.id);

  const started = Date.now();
  let res;
  try {
    res = await fetch(COMPILE_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body, signal: AbortSignal.timeout(90000) });
  } catch {
    return json({ error: "The LaTeX compiler didn't respond. Try again in a moment." }, 502);
  }
  const type = res.headers.get("Content-Type") || "";
  if (res.ok && type.includes("pdf")) {
    const pdf = await res.arrayBuffer();
    if (cache) waitUntil(cache.put(key, new Response(pdf, { headers: { "Content-Type": "application/pdf", "Cache-Control": "public, max-age=86400" } })));
    return new Response(pdf, { headers: { "Content-Type": "application/pdf", "Cache-Control": "private, no-store", "X-Kowari-Compile-Ms": String(Date.now() - started) } });
  }
  const detail = await res.json().catch(() => ({}));
  if (detail.error === "COMPILATION_ERROR" || detail.logs) {
    const errors = pointAtSource(parseLog(detail.logs, main), input.files);
    return json({ error: errors.length ? errors[0].message : "LaTeX couldn't build the PDF.", errors, log: String(detail.logs || "").slice(-20000).replace(/__main_document__\.tex/g, main) }, 422);
  }
  return json({ error: detail.error ? `The compiler said: ${detail.error}` : `The compiler failed (${res.status}).` }, 502);
}
