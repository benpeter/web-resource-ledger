-- A setting for change notifications (phase 0379): 1 leaves out text that the page hides,
-- such as the answers of an FAQ. 0, the default, counts it as before.
-- Additive: the code before this migration runs with it.
ALTER TABLE change_watches ADD COLUMN ignore_hidden INTEGER NOT NULL DEFAULT 0 CHECK (ignore_hidden IN (0, 1));
