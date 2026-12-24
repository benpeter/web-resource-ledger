-- Phase 0293: the emails about crawls. One switch for a crawl that is done or
-- stopped and for one that waits. Additive: the code before runs with it.
ALTER TABLE notification_preferences ADD COLUMN notify_crawl_finished INTEGER NOT NULL DEFAULT 1 CHECK (notify_crawl_finished IN (0, 1));
