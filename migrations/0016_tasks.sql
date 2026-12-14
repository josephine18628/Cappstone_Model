-- Project management: tasks (board, list, timeline, calendar), comments, and an activity log
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  milestone_id TEXT REFERENCES milestones(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'todo',      -- todo | doing | review | done
  priority TEXT NOT NULL DEFAULT 'none',    -- none | low | medium | high | urgent
  assignee_email TEXT,
  start_date TEXT,                          -- YYYY-MM-DD
  due_date TEXT,                            -- YYYY-MM-DD
  labels TEXT NOT NULL DEFAULT '[]',        -- JSON array of strings
  checklist TEXT NOT NULL DEFAULT '[]',     -- JSON: [{ id, text, done }]
  position REAL NOT NULL DEFAULT 0,         -- order within its status column
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  started_at INTEGER,
  completed_at INTEGER
);
CREATE INDEX tasks_project ON tasks(project_id, status, position);
CREATE INDEX tasks_due ON tasks(project_id, due_date);
CREATE INDEX tasks_assignee ON tasks(assignee_email, status);

CREATE TABLE task_comments (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX task_comments_task ON task_comments(task_id, created_at);

CREATE TABLE project_activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor TEXT NOT NULL,                       -- name shown ("Ama", "Ama (via Claude)")
  kind TEXT NOT NULL,                        -- created | status | assigned | due | commented | completed | edited | deleted
  detail TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX project_activity_project ON project_activity(project_id, created_at);
CREATE INDEX project_activity_task ON project_activity(task_id, created_at);

-- Milestones become phases on the timeline
ALTER TABLE milestones ADD COLUMN start_date TEXT;
