-- Feedback forms that admins build and send to everyone or to people at particular schools
CREATE TABLE forms (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT 'Untitled form',
  description TEXT NOT NULL DEFAULT '',
  blocks TEXT NOT NULL DEFAULT '[]',      -- JSON: questions and layout blocks, in order
  settings TEXT NOT NULL DEFAULT '{}',    -- JSON: thank-you message, button label
  audience TEXT NOT NULL DEFAULT '{"type":"all"}', -- JSON: { type: "all" | "schools", schoolIds, roles }
  status TEXT NOT NULL DEFAULT 'draft',   -- draft | live | closed
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  published_at INTEGER,
  closed_at INTEGER,
  emailed_at INTEGER
);
CREATE INDEX forms_status ON forms(status, published_at);

CREATE TABLE form_responses (
  id TEXT PRIMARY KEY,
  form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answers TEXT NOT NULL,                  -- JSON: { blockId: answer }
  created_at INTEGER NOT NULL,
  UNIQUE (form_id, user_id)
);
CREATE INDEX form_responses_form ON form_responses(form_id, created_at);

-- "Not now" on a form: it stops appearing on that person's dashboard
CREATE TABLE form_dismissals (
  form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dismissed_at INTEGER NOT NULL,
  PRIMARY KEY (form_id, user_id)
);

-- Agents (MCP clients): personal access tokens, and OAuth for connector apps
CREATE TABLE api_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                     -- personal | oauth | refresh
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,                   -- first characters, to recognise a token in the list
  client_id TEXT,                         -- OAuth app that holds it
  parent_id TEXT,                         -- refresh token: the grant it belongs to
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  expires_at INTEGER,
  revoked_at INTEGER
);
CREATE INDEX api_tokens_user ON api_tokens(user_id, kind);

CREATE TABLE oauth_clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  redirect_uris TEXT NOT NULL,            -- JSON array
  created_at INTEGER NOT NULL
);

CREATE TABLE oauth_codes (
  code_hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

-- What agents did, for the person's own activity list and the admin dashboard
CREATE TABLE agent_calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_id TEXT,
  tool TEXT NOT NULL,
  ok INTEGER NOT NULL,
  ms INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX agent_calls_user ON agent_calls(user_id, created_at);
CREATE INDEX agent_calls_created ON agent_calls(created_at);
