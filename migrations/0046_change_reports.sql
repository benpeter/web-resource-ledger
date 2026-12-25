-- What a change report shows, and the weekly email (phases 0360 and 0362).
-- Additive: the code before this migration runs with it.
--
-- change_events.places: the places of the page that differ, as JSON:
--   { "count": 5, "shown": [{ "before": "…", "after": "…" }] }, at most three, those with a
--   price first. NULL for an error, a file, a text over 500 KB, and for older changes.
-- captures.changed_places: the same for the capture and the one before it, as JSON:
--   { "previousCaptureId", "addedWords", "removedWords", "before", "after", "places",
--   "placeCount" }. Not in the public record of the capture, because it has words of
--   another capture.
-- change_watches.weekly: 1 when email = 'daily' means once a week, on Monday. The Worker
--   before this migration then sends a daily email, and not none.
ALTER TABLE change_events ADD COLUMN places TEXT;
ALTER TABLE captures ADD COLUMN changed_places TEXT;
ALTER TABLE change_watches ADD COLUMN weekly INTEGER NOT NULL DEFAULT 0 CHECK (weekly IN (0, 1));

CREATE INDEX idx_change_watches_weekly ON change_watches (last_email_at) WHERE weekly = 1;
