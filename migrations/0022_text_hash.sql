-- Change detection for every capture (sites, phase 0221).
-- text_hash: 'sha256:' + hex SHA-256 of the page text (src/change-detection.js
--   pageText), or of the file for a fetch capture. NULL until computed; older
--   captures get it when a later capture of the same URL is compared with them.
-- text_changed: 1 when text_hash differs from the previous complete capture of
--   the same URL in the account, 0 when equal, NULL for a first capture.
ALTER TABLE captures ADD COLUMN text_hash TEXT;
ALTER TABLE captures ADD COLUMN text_changed INTEGER CHECK (text_changed IN (0, 1));
