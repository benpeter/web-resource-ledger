-- Site settings and the publish hook (sites, phase 0224).
-- A site is an account's captures of one host (captures.host, 0021). This
-- table holds the settings of the sites an owner keeps current: where the
-- sitemap is, whether WRL checks it daily, the cap per check, and the publish
-- hook (stored as the SHA-256 of its secret token, shown once).
CREATE TABLE sites (
  tenant_id               TEXT    NOT NULL REFERENCES tenants(id),
  host                    TEXT    NOT NULL,
  sitemap_url             TEXT    NOT NULL,
  daily_check             INTEGER NOT NULL DEFAULT 0 CHECK (daily_check IN (0, 1)),
  max_captures_per_check  INTEGER NOT NULL DEFAULT 100,
  hook_delay_seconds      INTEGER NOT NULL DEFAULT 60,
  hook_token_hash         TEXT    UNIQUE,
  hook_created_at         TEXT,
  hook_last_call_at       TEXT,
  hook_last_call          TEXT,   -- JSON: what the last call did
  check_requested_at      TEXT,
  last_check_at           TEXT,
  last_check              TEXT,   -- JSON: result of the last check
  created_at              TEXT    NOT NULL,
  updated_at              TEXT    NOT NULL,
  PRIMARY KEY (tenant_id, host)
);

CREATE INDEX idx_sites_due ON sites (check_requested_at, last_check_at);

-- How a capture was started, for the ones a site started: 'publish' (a hook
-- call or check with URLs) or 'check' (a site check). NULL for all others.
ALTER TABLE captures ADD COLUMN source TEXT;
