-- Files can now be edited in the browser (PDF annotations, Word edits) and saved back
ALTER TABLE files ADD COLUMN updated_at INTEGER;
ALTER TABLE files ADD COLUMN updated_by TEXT;
