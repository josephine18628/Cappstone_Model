-- Uploaded PDF and Word files. The bytes live in R2 (binding FILES) under files/<owner>/<id>.
CREATE TABLE files (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX files_owner ON files(owner_id, created_at);
CREATE INDEX files_project ON files(project_id);
