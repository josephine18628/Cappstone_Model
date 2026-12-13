// Uploaded files: PDF and Word (.docx) only, stored privately in R2.
import { visibleProject } from "./team.js";

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FILES = 300;
export const KINDS = {
  pdf: { type: "application/pdf", ext: ".pdf" },
  docx: { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: ".docx" },
};

export const fileKey = (f) => `files/${f.owner_id}/${f.id}`;
// The copy before the most recent save, so one bad save can be undone
export const previousKey = (f) => `${fileKey(f)}/previous`;

// Decide the kind from the bytes, not the browser's claim: a PDF starts with %PDF-,
// a .docx is a zip whose directory lists word/document.xml
export function detectKind(name, bytes) {
  const lower = name.toLowerCase();
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 5));
  if (lower.endsWith(".pdf") && head === "%PDF-") return "pdf";
  if (lower.endsWith(".docx") && head.startsWith("PK\x03\x04")) {
    const tail = new TextDecoder("latin1").decode(bytes.subarray(Math.max(0, bytes.length - 65536)));
    if (tail.includes("word/document.xml") && tail.includes("[Content_Types].xml")) return "docx";
  }
  return null;
}

// Keep a readable name without path parts or control characters
export function cleanFileName(name, kind) {
  const base = String(name || "").split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f"]/g, "").trim().slice(0, 150);
  return base || `Untitled${KINDS[kind].ext}`;
}

// Owner, or a teammate assigned to the file's project
export async function fileAccess(env, fileId, user) {
  const file = await env.DB.prepare("SELECT * FROM files WHERE id = ?").bind(fileId).first();
  if (!file) return null;
  if (file.owner_id === user.id) return { file, role: "owner" };
  if (file.project_id && (await visibleProject(env, file.project_id, user))) return { file, role: "editor" };
  return null;
}

export const shapeFile = (f, extra = {}) => ({
  id: f.id, name: f.name, kind: f.kind, size: f.size, projectId: f.project_id, createdAt: f.created_at, updatedAt: f.updated_at || f.created_at, ...extra,
});
