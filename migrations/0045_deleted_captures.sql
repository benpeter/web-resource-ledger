-- What stays of a capture that its owner deleted (phase 0355).
--
-- A link to the capture answers "deleted by its owner" with these values, so
-- nobody takes it for a capture that never was. The address of the page is not
-- here: it can be the reason for the deletion.
-- Captures that WRL deletes itself (retention, a deleted account) leave no row.
-- ON DELETE CASCADE: an account must be deletable after a rollback to a Worker that
-- doesn't know this table, like the case tables (migration 0036).
CREATE TABLE deleted_captures (
  id           TEXT NOT NULL PRIMARY KEY
                 CHECK (id GLOB 'cap_[a-f0-9]*' AND length(id) = 36),
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  crawl_id     TEXT,  -- its signed list names the deleted captures
  completed_at TEXT,  -- NULL when the capture had failed
  bundle_hash  TEXT,
  wacz_sha256  TEXT,  -- of the signed file, as 'sha256:<hex>'
  deleted_at   TEXT NOT NULL
);

CREATE INDEX idx_deleted_captures_crawl ON deleted_captures (crawl_id) WHERE crawl_id IS NOT NULL;
