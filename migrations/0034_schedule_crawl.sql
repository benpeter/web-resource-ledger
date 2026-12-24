-- Phase 0312: crawls on a schedule. The settings of the crawl of a schedule (JSON;
-- NULL: it captures its list), when the email about the new and gone pages of a run
-- went out, and the indexes the minute cron finds the runs with that wait to be
-- compared or told. Additive: the code before this migration runs with it.
ALTER TABLE schedules ADD COLUMN crawl TEXT;
-- NULL: waits for an email. The time of the comparison if there is nothing to tell
ALTER TABLE crawls ADD COLUMN pages_notified_at TEXT;
CREATE INDEX idx_crawls_compare ON crawls (finished_at) WHERE compared IS NULL AND schedule_id IS NOT NULL AND scope <> 'list' AND finished_at IS NOT NULL;
CREATE INDEX idx_crawls_untold  ON crawls (schedule_id) WHERE compared IS NOT NULL AND pages_notified_at IS NULL;
