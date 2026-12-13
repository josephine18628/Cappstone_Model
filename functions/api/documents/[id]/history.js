// Edit sessions (who, when, how much) and saved versions
import { json } from "../../../../lib/auth.js";
import { documentAccess, toRoom } from "../../../../lib/documents.js";

export async function onRequestGet({ request, env, data, params }) {
  const access = await documentAccess(env, params.id, data.user);
  if (!access) return json({ error: "Document not found." }, 404);
  return toRoom(env, request, access.doc.id, data.user, "/__api/history");
}

// Save a named version now
export async function onRequestPost({ request, env, data, params }) {
  const access = await documentAccess(env, params.id, data.user);
  if (!access) return json({ error: "Document not found." }, 404);
  return toRoom(env, request, access.doc.id, data.user, "/__api/save-version");
}
