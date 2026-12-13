-- Teams, invites and projects. Each user owns one team (their own workspace) and can be a member of others.

CREATE TABLE team_members (
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (owner_id, member_id)
);

-- token_hash is the SHA-256 of the secret in the invite link
CREATE TABLE invites (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | accepted | declined | revoked
  email_status TEXT NOT NULL DEFAULT 'pending', -- pending | sent | failed
  accepted_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'idea',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Assignments are by email so people can be assigned while their invite is still pending
CREATE TABLE project_members (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, email)
);

CREATE INDEX team_members_member ON team_members(member_id);
CREATE INDEX invites_owner ON invites(owner_id, status);
CREATE INDEX invites_email ON invites(email, status);
CREATE INDEX projects_owner ON projects(owner_id);
CREATE INDEX project_members_email ON project_members(email);
