-- Sites PR 11: the "Site check problems" email and its switch, and how many
-- checks in a row could not read a site's sitemap.
ALTER TABLE notification_preferences ADD COLUMN notify_site_check_problems INTEGER NOT NULL DEFAULT 1 CHECK (notify_site_check_problems IN (0, 1));
ALTER TABLE sites ADD COLUMN sitemap_failures INTEGER NOT NULL DEFAULT 0;
