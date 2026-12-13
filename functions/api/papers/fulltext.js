// Fetches a paper's full text (HTML, JATS XML or PDF) for the in-app reader and section parser.
// Only URLs that our own lookup produced for this paper are fetched, so this is not an open proxy.
import { json } from "../../../lib/auth.js";
import { parsePaperId, resolve, coreFullText } from "../../../lib/papers/index.js";
import { USER_AGENT } from "../../../lib/papers/util.js";

const MAX_BYTES = 60 * 1024 * 1024;
// Structured text is tried first, so give up on it sooner and let the reader fall back to the PDF
const TYPES = {
  html: { accept: "text/html", contentType: "text/html; charset=utf-8", ok: /html/i, timeout: 15000 },
  jats: { accept: "application/xml", contentType: "application/xml; charset=utf-8", ok: /xml/i, timeout: 15000 },
  pdf: { accept: "application/pdf", contentType: "application/pdf", ok: /pdf|octet-stream/i, timeout: 25000 },
};

const normalizeText = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();

// The title (or, for long titles, its first eight words) appears as a phrase; line breaks and punctuation are ignored
function titleAppears(title, text) {
  const words = normalizeText(title).split(" ").filter(Boolean);
  if (words.length < 2) return true;
  return normalizeText(text).includes(words.slice(0, 8).join(" "));
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const parsed = parsePaperId(url.searchParams.get("id"));
  const index = Number(url.searchParams.get("index"));
  if (!parsed || !Number.isInteger(index) || index < 0) return json({ error: "Invalid request." }, 400);

  const paper = await resolve(parsed, env);
  const candidate = paper && paper.fulltext[index];
  if (!candidate) return json({ error: "No full text at this position." }, 404);

  // CORE serves extracted text through its authenticated API rather than a file URL
  if (candidate.kind === "text") {
    try {
      const text = await coreFullText(paper.coreId, env);
      if (!text) return json({ error: "CORE has no text for this paper." }, 404);
      // Repository records are sometimes attached to the wrong DOI, so the title must appear near the start
      if (!titleAppears(paper.title, text.slice(0, 6000))) return json({ error: "CORE's copy appears to be a different paper.", debug: text.slice(0, 700) }, 422);
      return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
    } catch {
      return json({ error: "CORE didn't respond." }, 502);
    }
  }

  const type = TYPES[candidate.kind];
  let upstream;
  try {
    upstream = await fetch(candidate.url, {
      headers: { "User-Agent": USER_AGENT, Accept: type.accept },
      redirect: "follow",
      signal: AbortSignal.timeout(type.timeout),
      cf: { cacheTtl: 86400, cacheEverything: true },
    });
  } catch {
    return json({ error: `${candidate.label} didn't respond.` }, 502);
  }
  if (!upstream.ok) return json({ error: `${candidate.label} returned ${upstream.status}.` }, 502);

  // Publishers often answer a PDF link with an HTML landing page; reject anything of the wrong type
  const contentType = upstream.headers.get("Content-Type") || "";
  if (!type.ok.test(contentType)) {
    // Usually a landing page, login or bot check, which the user's own browser can get past
    const message = /html/i.test(contentType) && candidate.kind === "pdf"
      ? `${candidate.label} showed a web page (often a sign-in or bot check) instead of the PDF. Open it on the source site.`
      : `${candidate.label} didn't return a ${candidate.kind.toUpperCase()} file.`;
    return json({ error: message, received: contentType.split(";")[0] || "unknown", openUrl: candidate.url }, 415);
  }
  const length = Number(upstream.headers.get("Content-Length") || 0);
  if (length > MAX_BYTES) return json({ error: "This file is too large to open here." }, 413);

  return new Response(upstream.body, {
    headers: {
      "Content-Type": type.contentType,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      // Never let fetched HTML run in our origin
      "Content-Security-Policy": "default-src 'none'; img-src * data:; style-src 'unsafe-inline'; sandbox",
      "X-Fulltext-Source": candidate.label,
    },
  });
}
