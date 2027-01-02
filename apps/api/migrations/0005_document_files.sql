-- CollabStudio Migration 0005: files attached to a document.
-- Only metadata lives here; the bytes are in the FileStore Durable Object named after the file id.

CREATE TABLE IF NOT EXISTS document_files (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL,
  uploaded_by TEXT,
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_document_files_doc_created
  ON document_files(document_id, created_at DESC);
