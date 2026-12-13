-- Login and sign-up attempts, used for rate limiting
CREATE TABLE auth_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX auth_attempts_lookup ON auth_attempts(kind, key, created_at);
