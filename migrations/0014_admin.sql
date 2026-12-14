-- When each person was last active (updated at most every 10 minutes), for the admin dashboard
ALTER TABLE users ADD COLUMN last_seen_at INTEGER;
CREATE INDEX users_last_seen ON users(last_seen_at);
CREATE INDEX users_created ON users(created_at);
CREATE INDEX ai_usage_created ON ai_usage(created_at);
CREATE INDEX idea_messages_role ON idea_messages(role, created_at);
