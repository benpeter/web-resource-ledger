-- Phase 0299: cases, named groups of an account's captures with a note per
-- capture. All columns of the later parts are here (the share_* ones are used
-- from phase 0302 on), because a migration is applied by hand before a merge.
--
-- ON DELETE CASCADE, which no other table here uses: src/retention.js and
-- deleteTenantRows delete captures and accounts, and those deletes must also
-- work when the Worker is rolled back to a version that doesn't know cases.
CREATE TABLE cases (
  id            TEXT    NOT NULL PRIMARY KEY,       -- case_ + 32 hex
  tenant_id     TEXT    NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name          TEXT    NOT NULL,
  description   TEXT    NOT NULL DEFAULT '',
  next_item_no  INTEGER NOT NULL DEFAULT 1,         -- never goes down
  share_token   TEXT,                               -- NULL: sharing is off
  share_notes   INTEGER NOT NULL DEFAULT 0 CHECK (share_notes IN (0, 1)),
  shared_at     TEXT,
  created_at    TEXT    NOT NULL,
  updated_at    TEXT    NOT NULL
);
CREATE INDEX idx_cases_tenant_updated ON cases (tenant_id, updated_at DESC);
CREATE UNIQUE INDEX idx_cases_share_token ON cases (share_token) WHERE share_token IS NOT NULL;

CREATE TABLE case_items (
  case_id     TEXT    NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  capture_id  TEXT    NOT NULL REFERENCES captures(id) ON DELETE CASCADE,
  item_no     INTEGER NOT NULL,                     -- never used again in the case
  note        TEXT    NOT NULL DEFAULT '',
  added_at    TEXT    NOT NULL,
  PRIMARY KEY (case_id, capture_id)
);
CREATE UNIQUE INDEX idx_case_items_no ON case_items (case_id, item_no);
CREATE INDEX idx_case_items_capture ON case_items (capture_id);
