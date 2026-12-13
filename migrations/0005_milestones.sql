-- Project milestones: deadlines, who's responsible, and progress
CREATE TABLE milestones (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  due_date TEXT, -- YYYY-MM-DD
  status TEXT NOT NULL DEFAULT 'todo', -- todo | doing | done
  assignee_email TEXT,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER
);

CREATE INDEX milestones_project ON milestones(project_id, due_date);
