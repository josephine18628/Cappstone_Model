// File details for the viewer page
import { json } from "../../../../lib/auth.js";
import { fileAccess, shapeFile } from "../../../../lib/files.js";

export async function onRequestGet({ env, data, params }) {
  const access = await fileAccess(env, params.id, data.user);
  if (!access) return json({ error: "File not found." }, 404);
  const f = access.file;
  const names = await env.DB.prepare("SELECT id, name FROM users WHERE id IN (?, ?)").bind(f.owner_id, f.updated_by || f.owner_id).all();
  const nameOf = (id) => names.results.find((u) => u.id === id)?.name;
  return json({
    file: shapeFile(f, { role: access.role, ownerName: nameOf(f.owner_id), updatedBy: f.updated_by ? nameOf(f.updated_by) : null }),
    me: { id: data.user.id, name: data.user.name, avatar: data.user.avatar },
  });
}
