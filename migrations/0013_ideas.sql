-- Ideas: a chat with the Idea Coach, the research behind it, and the ideas it produced.
CREATE TABLE idea_chats (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL,                     -- 'find' (help me find one) | 'have' (I have an idea)
  tracks TEXT NOT NULL DEFAULT '[]',      -- JSON: applied | entrepreneurship | thesis
  title TEXT NOT NULL DEFAULT 'New idea chat',
  status TEXT NOT NULL DEFAULT 'interview', -- interview | researching | ideas | committed
  brief TEXT NOT NULL DEFAULT '{}',       -- JSON: what the coach has learned
  coverage TEXT NOT NULL DEFAULT '{}',    -- JSON: how well each part of the brief is known (0-2)
  corpus TEXT,                            -- JSON: papers, datasets and gaps from the last research run
  research_started_at INTEGER,
  research_error TEXT,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idea_chats_user ON idea_chats(user_id, updated_at);

CREATE TABLE idea_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id TEXT NOT NULL REFERENCES idea_chats(id) ON DELETE CASCADE,
  role TEXT NOT NULL,                     -- user | assistant | research
  content TEXT NOT NULL DEFAULT '',
  data TEXT,                              -- JSON: quick replies, actions, research summary
  created_at INTEGER NOT NULL
);
CREATE INDEX idea_messages_chat ON idea_messages(chat_id, id);

CREATE TABLE ideas (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES idea_chats(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  batch INTEGER NOT NULL DEFAULT 1,
  rank INTEGER NOT NULL DEFAULT 0,
  track TEXT NOT NULL,
  title TEXT NOT NULL,
  data TEXT NOT NULL,                     -- JSON: the full idea with its evidence
  status TEXT NOT NULL DEFAULT 'new',     -- new | liked | dismissed | chosen
  created_at INTEGER NOT NULL
);
CREATE INDEX ideas_chat ON ideas(chat_id, batch, rank);

-- What each AI call cost, for visibility and limits
CREATE TABLE ai_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT,
  chat_id TEXT,
  purpose TEXT,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX ai_usage_user ON ai_usage(user_id, created_at);

-- A project made from an idea keeps its track and the idea itself
ALTER TABLE projects ADD COLUMN track TEXT;
ALTER TABLE projects ADD COLUMN idea TEXT;
-- Collections can belong to a project, so the whole team sees the papers behind it
ALTER TABLE collections ADD COLUMN project_id TEXT REFERENCES projects(id) ON DELETE SET NULL;
-- Content a template fills in on first open (e.g. the project title and a drafted Chapter 1)
ALTER TABLE documents ADD COLUMN seed TEXT;
