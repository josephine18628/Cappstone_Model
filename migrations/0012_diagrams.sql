-- Diagrams (Resources): source text rendered by Kroki (kroki.io). The last rendered SVG is kept
-- so lists and documents can show it without rendering again.
CREATE TABLE diagrams (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT 'Untitled diagram',
  type TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  svg TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT
);
CREATE INDEX diagrams_owner ON diagrams(owner_id, updated_at);
CREATE INDEX diagrams_project ON diagrams(project_id);
