-- Project messaging: a conversation per project, with mentions, task references, replies and reactions
CREATE TABLE project_messages (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,                        -- text with @[Name](email) and #[Title](taskId) tokens
  reply_to TEXT,                             -- the message this answers
  mentions TEXT NOT NULL DEFAULT '[]',       -- JSON: emails mentioned (validated against the project's people)
  agent TEXT,                                -- set when an agent posted it on the person's behalf
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,               -- bumped by edits, deletes and reactions, so clients can catch up
  edited_at INTEGER,
  deleted_at INTEGER
);
CREATE INDEX project_messages_project ON project_messages(project_id, created_at);
CREATE INDEX project_messages_updated ON project_messages(project_id, updated_at);

CREATE TABLE message_reactions (
  message_id TEXT NOT NULL REFERENCES project_messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);

-- Where each person has read up to, for unread counts and mention badges
CREATE TABLE project_reads (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, user_id)
);
