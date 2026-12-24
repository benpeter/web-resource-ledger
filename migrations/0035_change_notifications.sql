-- Phase 0310: change notifications. A watch is what an account set for a
-- schedule, a site or a page (src/change-watches.js); a change event is a
-- change that was reported for it (src/change-notifications.js). Phase 0311
-- sends the emails, so the columns email, last_email_at and emailed_at are
-- here already. Additive: the code before this migration runs with it.

CREATE TABLE change_watches (
  id               TEXT    NOT NULL PRIMARY KEY,
  tenant_id        TEXT    NOT NULL REFERENCES tenants(id),
  scope            TEXT    NOT NULL CHECK (scope IN ('schedule', 'site', 'page')),
  target           TEXT    NOT NULL,   -- schedule id, host as in captures.host, or URL
  email            TEXT    NOT NULL DEFAULT 'off' CHECK (email IN ('off', 'daily', 'immediate')),
  min_words        INTEGER NOT NULL DEFAULT 1 CHECK (min_words BETWEEN 1 AND 10000),
  ignore_numbers   INTEGER NOT NULL DEFAULT 0 CHECK (ignore_numbers IN (0, 1)),
  ignore_selectors TEXT,               -- JSON array of CSS selectors
  muted            INTEGER NOT NULL DEFAULT 0 CHECK (muted IN (0, 1)),
  last_change_at   TEXT,
  last_email_at    TEXT,
  created_at       TEXT    NOT NULL,
  updated_at       TEXT    NOT NULL,
  UNIQUE (tenant_id, scope, target)
);

CREATE TABLE change_events (
  id                  TEXT    NOT NULL PRIMARY KEY,
  tenant_id           TEXT    NOT NULL REFERENCES tenants(id),
  watch_id            TEXT    NOT NULL,
  capture_id          TEXT    NOT NULL,
  previous_capture_id TEXT    NOT NULL,
  crawl_id            TEXT,
  url                 TEXT    NOT NULL,
  kind                TEXT    NOT NULL CHECK (kind IN ('text', 'error', 'back')),
  added_words         INTEGER,
  removed_words       INTEGER,
  before_text         TEXT    CHECK (before_text IS NULL OR length(before_text) <= 200),
  after_text          TEXT    CHECK (after_text IS NULL OR length(after_text) <= 200),
  http_status         INTEGER,
  previous_status     INTEGER,
  created_at          TEXT    NOT NULL,
  emailed_at          TEXT,   -- NULL: waits for an email. The time of the change if its watch sends none
  UNIQUE (watch_id, capture_id)
);
CREATE INDEX idx_change_events_unsent ON change_events (watch_id, created_at) WHERE emailed_at IS NULL;
CREATE INDEX idx_change_events_page   ON change_events (watch_id, url, created_at DESC);

-- The account switch for all change emails. It sends nothing by itself:
-- change_watches is empty until the user sets something.
ALTER TABLE notification_preferences ADD COLUMN notify_page_changes INTEGER NOT NULL DEFAULT 1 CHECK (notify_page_changes IN (0, 1));
