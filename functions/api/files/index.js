import { json } from "../../../lib/auth.js";
import { visibleProject } from "../../../lib/team.js";
import { MAX_FILE_BYTES, MAX_FILES, KINDS, detectKind, cleanFileName, fileKey, shapeFile } from "../../../lib/files.js";

// My files, plus files in projects I'm assigned to
export async function onRequestGet({ env, data }) {
  const me = data.user;
  const { results } = await env.DB.prepare(
    `SELECT f.*, u.name AS owner_name, p.title AS project_title FROM files f
     JOIN users u ON u.id = f.owner_id
     LEFT JOIN projects p ON p.id = f.project_id
     WHERE f.owner_id = ?1 OR (f.project_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM project_members pm JOIN team_members t ON t.owner_id = f.owner_id AND t.member_id = ?1
       WHERE pm.project_id = f.project_id AND pm.email = ?2))
     ORDER BY f.created_at DESC`
  ).bind(me.id, me.email).all();
  return json({ files: results.map((f) => shapeFile(f, { role: f.owner_id === me.id ? "owner" : "viewer", ownerName: f.owner_name, projectTitle: f.project_title })) });
}

// Upload one PDF or .docx (multipart field "file", optional "projectId")
export async function onRequestPost({ request, env, data }) {
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > MAX_FILE_BYTES + 64 * 1024) return json({ error: "Files can be up to 25 MB." }, 413);
  let form;
  try {
    form = await request.formData();
  } catch {
    return json({ error: "Choose a file to upload." }, 400);
  }
  const upload = form.get("file");
  if (!upload || typeof upload === "string") return json({ error: "Choose a file to upload." }, 400);
  if (upload.size > MAX_FILE_BYTES) return json({ error: "Files can be up to 25 MB." }, 413);
  if (upload.size === 0) return json({ error: "That file is empty." }, 400);

  const bytes = new Uint8Array(await upload.arrayBuffer());
  const kind = detectKind(upload.name || "", bytes);
  if (!kind) return json({ error: "Only PDF and Word (.docx) files can be uploaded." }, 415);

  let projectId = null;
  const wanted = form.get("projectId");
  if (wanted) {
    const access = await visibleProject(env, String(wanted), data.user);
    if (!access || access.role !== "owner") return json({ error: "You can only add files to your own projects." }, 403);
    projectId = access.project.id;
  }
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM files WHERE owner_id = ?").bind(data.user.id).first();
  if (n >= MAX_FILES) return json({ error: `You can keep up to ${MAX_FILES} files.` }, 400);

  const file = { id: crypto.randomUUID(), owner_id: data.user.id, project_id: projectId, name: cleanFileName(upload.name, kind), kind, size: bytes.length, created_at: Date.now() };
  await env.FILES.put(fileKey(file), bytes, { httpMetadata: { contentType: KINDS[kind].type } });
  await env.DB.prepare("INSERT INTO files (id, owner_id, project_id, name, kind, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(file.id, file.owner_id, file.project_id, file.name, file.kind, file.size, file.created_at).run();
  return json({ file: shapeFile(file, { role: "owner" }) }, 201);
}
