-- Profile pictures (DiceBear style + seed) and confirmed email changes
ALTER TABLE users ADD COLUMN avatar_style TEXT;
ALTER TABLE users ADD COLUMN avatar_seed TEXT;

-- token_hash is the SHA-256 of the secret in the confirmation link sent to the new address
CREATE TABLE email_changes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  new_email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX email_changes_user ON email_changes(user_id);
