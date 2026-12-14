-- Roles, feature gating, supervisors and document reviews

-- Someone's role on a project: a member of the team, or the supervisor who reviews the work
ALTER TABLE project_members ADD COLUMN role TEXT NOT NULL DEFAULT 'member'; -- member | supervisor

-- What each role can use (presets an admin edits); missing rows fall back to the defaults in lib/features.js
CREATE TABLE role_features (
  role TEXT NOT NULL,
  feature TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (role, feature)
);

-- Exceptions for one person (allow or block a feature regardless of their role)
CREATE TABLE user_features (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  feature TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  granted_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  note TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, feature)
);

-- Feature switches for everyone: 'roles' (follow role presets), 'on' (everyone) or 'off' (no one)
CREATE TABLE feature_flags (
  feature TEXT PRIMARY KEY,
  state TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- A supervisor's review of a document: a verdict, tags and comments
CREATE TABLE document_reviews (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  reviewer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  verdict TEXT NOT NULL,                     -- approved | changes | comment
  tags TEXT NOT NULL DEFAULT '[]',           -- JSON: tag ids
  body TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  resolved_at INTEGER,
  resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX document_reviews_doc ON document_reviews(document_id, created_at);
CREATE INDEX document_reviews_project ON document_reviews(project_id, created_at);

-- A supervisor's own feedback tags ("Strong methodology", "Cite more sources"…)
CREATE TABLE review_tags (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (owner_id, name)
);
