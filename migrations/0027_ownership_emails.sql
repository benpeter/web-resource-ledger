-- Sites PR 16: the switch for the site ownership emails (a missed 30-day check, an ended verification).
ALTER TABLE notification_preferences ADD COLUMN notify_site_ownership INTEGER NOT NULL DEFAULT 1 CHECK (notify_site_ownership IN (0, 1));
