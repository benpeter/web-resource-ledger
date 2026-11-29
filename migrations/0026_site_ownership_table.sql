-- Sites PR 14: ownership gets a table of its own, so that DELETE /v1/sites/{host}
-- (stop keeping the site current) doesn't end a verification or a public
-- history, and a host can be verified without site settings. The ownership_*
-- columns 0025 added to sites are no longer read; they held no production data.
CREATE TABLE site_ownership (
  tenant_id          TEXT    NOT NULL REFERENCES tenants(id),
  host               TEXT    NOT NULL,
  token              TEXT    NOT NULL,          -- wrlv_...; not a secret
  method             TEXT    CHECK (method IN ('file', 'dns')),
  confirmed_at       TEXT,                      -- first passed check of the current run; NULL = not confirmed
  last_found_at      TEXT,
  last_checked_at    TEXT,
  next_check_at      TEXT,
  failed_checks      INTEGER NOT NULL DEFAULT 0,
  unreachable_since  TEXT,                      -- start of a run of 30-day checks without an answer
  last_check         TEXT,                      -- JSON: { at, ok, results: [{ method, reason, detail }] }
  ended_at           TEXT,
  public_enabled     INTEGER NOT NULL DEFAULT 0 CHECK (public_enabled IN (0, 1)),
  public_enabled_at  TEXT,
  public_accepted_at TEXT,
  suspended_at       TEXT,
  suspended_reason   TEXT,
  created_at         TEXT    NOT NULL,
  updated_at         TEXT    NOT NULL,
  PRIMARY KEY (tenant_id, host)
);
CREATE INDEX idx_site_ownership_due ON site_ownership (next_check_at) WHERE confirmed_at IS NOT NULL;
CREATE UNIQUE INDEX idx_site_public_host ON site_ownership (host) WHERE public_enabled = 1;
DROP INDEX IF EXISTS idx_sites_ownership_due;
