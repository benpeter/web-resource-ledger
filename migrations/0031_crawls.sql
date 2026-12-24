-- Phase 0287: the run engine. A due schedule becomes a crawl with one row per
-- page, and the minute cron starts the pages a few at a time (src/crawls.js).
-- The tables already have the columns of a crawl that follows links; for a list
-- they stay empty. Additive: the code before this migration runs with it.

-- One run over a set of pages: a crawl, a list, or a run of a schedule.
CREATE TABLE crawls (
  id                  TEXT    NOT NULL PRIMARY KEY
                                CHECK (id GLOB 'crl_[a-f0-9]*' AND length(id) = 36),
  tenant_id           TEXT    NOT NULL REFERENCES tenants(id),
  schedule_id         TEXT    REFERENCES schedules(id),
  name                TEXT    CHECK (name IS NULL OR length(name) BETWEEN 1 AND 128),
  scope               TEXT    NOT NULL CHECK (scope IN ('list', 'host', 'subdomains')),
  start_urls          TEXT,   -- JSON array; NULL for scope list, whose URLs are its pages
  path_prefix         TEXT,
  max_depth           INTEGER,
  max_pages           INTEGER NOT NULL,
  use_sitemap         INTEGER NOT NULL DEFAULT 0 CHECK (use_sitemap IN (0, 1)),
  ignore_robots       INTEGER NOT NULL DEFAULT 0 CHECK (ignore_robots IN (0, 1)),
  qualified_timestamp INTEGER CHECK (qualified_timestamp IN (0, 1)),
  status              TEXT    NOT NULL DEFAULT 'running'
                                CHECK (status IN ('running', 'waiting', 'complete', 'cancelled', 'stopped')),
  end_reason          TEXT,
  waiting_since       TEXT,
  hosts               TEXT,   -- JSON: per host robots result, crawl delay, slow-down, sitemap count
  outside_links       INTEGER NOT NULL DEFAULT 0,
  not_listed          INTEGER NOT NULL DEFAULT 0,
  skipped_starts      INTEGER NOT NULL DEFAULT 0,
  counts              TEXT,   -- JSON, written when the crawl ends
  compared            TEXT,   -- JSON: previousCrawlId, newPages, changedPages, gonePages
  manifest_hash       TEXT,
  manifest_state      TEXT    CHECK (manifest_state IN ('due', 'done', 'failed')),
  notified_at         TEXT,
  created_at          TEXT    NOT NULL,
  finished_at         TEXT
);
CREATE INDEX idx_crawls_active   ON crawls (created_at) WHERE status IN ('running', 'waiting');
CREATE INDEX idx_crawls_tenant   ON crawls (tenant_id, created_at DESC);
CREATE INDEX idx_crawls_schedule ON crawls (schedule_id, created_at DESC) WHERE schedule_id IS NOT NULL;

CREATE TABLE crawl_pages (
  crawl_id    TEXT    NOT NULL REFERENCES crawls(id),
  n           INTEGER NOT NULL,
  url         TEXT    NOT NULL CHECK (length(url) <= 2048),
  url_key     TEXT    NOT NULL,
  host        TEXT    NOT NULL,
  depth       INTEGER NOT NULL DEFAULT 0,
  found_by    TEXT    NOT NULL CHECK (found_by IN ('start', 'link', 'sitemap')),
  found_on    INTEGER,           -- n of the page that has the link
  state       TEXT    NOT NULL DEFAULT 'queued'
                        CHECK (state IN ('queued', 'capturing', 'captured', 'failed', 'left_out')),
  reason      TEXT,
  capture_id  TEXT,
  started_at  TEXT,
  http_status INTEGER,
  final_url   TEXT,
  links_read  INTEGER NOT NULL DEFAULT 0 CHECK (links_read IN (0, 1)),
  change      TEXT    CHECK (change IN ('new', 'changed', 'gone')),
  PRIMARY KEY (crawl_id, n),
  UNIQUE (crawl_id, url_key)
) WITHOUT ROWID;
CREATE INDEX idx_crawl_pages_state   ON crawl_pages (crawl_id, state, depth, n);
CREATE INDEX idx_crawl_pages_capture ON crawl_pages (capture_id) WHERE capture_id IS NOT NULL;
CREATE INDEX idx_crawl_pages_host    ON crawl_pages (host, started_at) WHERE started_at IS NOT NULL;

ALTER TABLE captures ADD COLUMN crawl_id TEXT REFERENCES crawls(id);
CREATE INDEX idx_captures_crawl ON captures (crawl_id, created_at DESC) WHERE crawl_id IS NOT NULL;
