-- Sites PR 19: the first run of a site reports when it is done. run_report keeps
-- {at, ids} of the captures a check with maxCaptures started, until the email is sent.
ALTER TABLE sites ADD COLUMN run_report TEXT;
ALTER TABLE notification_preferences ADD COLUMN notify_site_first_run INTEGER NOT NULL DEFAULT 1 CHECK (notify_site_first_run IN (0, 1));
