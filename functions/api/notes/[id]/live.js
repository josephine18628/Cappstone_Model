// WebSocket for a note's live room (whiteboards, sticky boards and typed notes all sync with Yjs)
import { json } from "../../../../lib/auth.js";
import { toRoom } from "../../../../lib/documents.js";
import { noteAccess } from "./index.js";

export async function onRequestGet({ request, env, data, params }) {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "Expected a WebSocket." }, 426);
  if (request.headers.get("Origin") !== new URL(request.url).origin) return json({ error: "Cross-site connection blocked." }, 403);
  const access = await noteAccess(env, params.id, data.user);
  if (!access) return json({ error: "Note not found." }, 404);
  return toRoom(env, request, access.doc.id, data.user);
}
