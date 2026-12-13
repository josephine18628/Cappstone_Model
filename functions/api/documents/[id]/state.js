// Document content as binary Yjs state: the current text, or ?version=ID for a saved version
import { json } from "../../../../lib/auth.js";
import { documentAccess, toRoom } from "../../../../lib/documents.js";

export async function onRequestGet({ request, env, data, params }) {
  const access = await documentAccess(env, params.id, data.user);
  if (!access) return json({ error: "Document not found." }, 404);
  const version = new URL(request.url).searchParams.get("version");
  if (version && !/^\d+$/.test(version)) return json({ error: "Invalid version." }, 400);
  return toRoom(env, request, access.doc.id, data.user, version ? `/__api/version/${version}` : "/__api/state");
}
