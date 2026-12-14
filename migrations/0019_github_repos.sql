-- Connecting GitHub (a GitHub App, user-to-server tokens) and a repository per project

-- One GitHub account per Kowari user. Tokens are encrypted (AES-GCM, KOWARI_SECRET_KEY) and rotate:
-- access tokens last 8 hours, refresh tokens 6 months, and each refresh replaces both.
CREATE TABLE github_accounts (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  github_id INTEGER NOT NULL,
  login TEXT NOT NULL,
  name TEXT,
  avatar_url TEXT,
  access_token TEXT NOT NULL,          -- encrypted
  access_expires_at INTEGER,           -- null: doesn't expire
  refresh_token TEXT,                  -- encrypted
  refresh_expires_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- The sign-in round trip: state (forgery protection) and the PKCE verifier, for ten minutes
CREATE TABLE github_oauth_states (
  state TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_verifier TEXT NOT NULL,
  return_to TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- A project's repository
CREATE TABLE project_repos (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  repo_id INTEGER NOT NULL,
  full_name TEXT NOT NULL,             -- owner/name
  html_url TEXT NOT NULL,
  default_branch TEXT NOT NULL DEFAULT 'main',
  private INTEGER NOT NULL DEFAULT 1,
  created_by_kowari INTEGER NOT NULL DEFAULT 0,
  linked_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  linked_at INTEGER NOT NULL
);
CREATE INDEX project_repos_name ON project_repos(full_name);
