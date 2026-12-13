-- Documents. The content lives in the collaboration Durable Object; this table holds what lists and access checks need.
CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT 'Untitled',
  template TEXT NOT NULL DEFAULT 'blank',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_edited_by TEXT
);

CREATE INDEX documents_owner ON documents(owner_id, updated_at);
CREATE INDEX documents_project ON documents(project_id);
