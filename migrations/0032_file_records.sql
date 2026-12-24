-- Phase 0296: file records. WRL signs and timestamps the SHA-256 hashes of
-- files the account already has, such as a chat export. The files never reach
-- WRL. Unlike captures, a record is visible to its account only, so it has its
-- own table and no route reads it without tenant_id. datapackage and digest
-- hold the two signed files as text, exactly as served.
CREATE TABLE file_records (
  id                         TEXT    PRIMARY KEY,  -- rec_<32 hex>
  tenant_id                  TEXT    NOT NULL REFERENCES tenants(id),
  created_at                 TEXT    NOT NULL,
  tool                       TEXT    NOT NULL,     -- the app, as the account stated it
  note                       TEXT,                 -- for the account only, not signed
  file_count                 INTEGER NOT NULL,
  total_bytes                INTEGER NOT NULL,
  bundle_hash                TEXT    NOT NULL,
  key_id                     TEXT    NOT NULL,
  timestamp_status           TEXT    NOT NULL,
  qualified_timestamp_status TEXT    NOT NULL,     -- present, failed or skipped
  datapackage                TEXT    NOT NULL,
  digest                     TEXT    NOT NULL
);
CREATE INDEX idx_file_records_tenant ON file_records (tenant_id, created_at DESC, id);
