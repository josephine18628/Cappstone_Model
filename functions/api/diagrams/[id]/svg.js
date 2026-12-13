// The last rendered picture, for previews, documents and downloads. ?download=1 saves it as a file.
import { json } from "../../../../lib/auth.js";
import { diagramAccess } from "../../../../lib/diagrams.js";

export async function onRequestGet({ request, env, data, params }) {
  const access = await diagramAccess(env, params.id, data.user);
  if (!access || !access.diagram.svg) return json({ error: "Diagram not found." }, 404);
  const name = `${access.diagram.title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "diagram"}.svg`;
  return new Response(access.diagram.svg, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Content-Disposition": `${new URL(request.url).searchParams.has("download") ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      // Opened directly, an SVG could carry script; this keeps it inert
      "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:",
    },
  });
}
