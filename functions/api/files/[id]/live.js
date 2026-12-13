// WebSocket for live annotation and editing presence on an uploaded file. Each file gets its own
// collaboration room (the same Durable Object class as documents, named "file:<id>").
import { json } from "../../../../lib/auth.js";
import { toRoom } from "../../../../lib/documents.js";
import { fileAccess } from "../../../../lib/files.js";

export async function onRequestGet({ request, env, data, params }) {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "Expected a WebSocket." }, 426);
  if (request.headers.get("Origin") !== new URL(request.url).origin) return json({ error: "Cross-site connection blocked." }, 403);
  const access = await fileAccess(env, params.id, data.user);
  if (!access) return json({ error: "File not found." }, 404);
  return toRoom(env, request, `file:${access.file.id}`, data.user);
}
