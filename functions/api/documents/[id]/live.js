// WebSocket for live editing: check access, then hand the connection to the document's Durable Object
import { json } from "../../../../lib/auth.js";
import { documentAccess, toRoom } from "../../../../lib/documents.js";

export async function onRequestGet({ request, env, data, params }) {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "Expected a WebSocket." }, 426);
  // Browsers send cookies with cross-site WebSockets, so only accept connections opened by our own pages
  if (request.headers.get("Origin") !== new URL(request.url).origin) return json({ error: "Cross-site connection blocked." }, 403);
  const access = await documentAccess(env, params.id, data.user);
  if (!access) return json({ error: "Document not found." }, 404);
  return toRoom(env, request, access.doc.id, data.user);
}
