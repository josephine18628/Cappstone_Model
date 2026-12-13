-- Saved papers and collections

-- Snapshot of each saved paper's metadata so the library loads without calling the sources
CREATE TABLE papers (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE bookmarks (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  paper_id TEXT NOT NULL REFERENCES papers(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, paper_id)
);

CREATE TABLE collections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE TABLE collection_papers (
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  paper_id TEXT NOT NULL REFERENCES papers(id),
  added_at INTEGER NOT NULL,
  PRIMARY KEY (collection_id, paper_id)
);

CREATE INDEX bookmarks_user ON bookmarks(user_id, created_at);
CREATE INDEX collections_user ON collections(user_id);
