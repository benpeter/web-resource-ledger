-- Phase 0333: file records as items of a case, next to its captures. A table of
-- its own, because case_items.capture_id is NOT NULL and part of its key. The
-- numbers come from cases.next_item_no, which both tables use.
--
-- ON DELETE CASCADE for the reason 0036 gives: deletes of accounts, cases and
-- records must also work in a version of the Worker that doesn't know the table.
CREATE TABLE case_records (
  case_id     TEXT    NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  record_id   TEXT    NOT NULL REFERENCES file_records(id) ON DELETE CASCADE,
  item_no     INTEGER NOT NULL,                     -- never used again in the case
  note        TEXT    NOT NULL DEFAULT '',
  added_at    TEXT    NOT NULL,
  PRIMARY KEY (case_id, record_id)
);
CREATE UNIQUE INDEX idx_case_records_no ON case_records (case_id, item_no);
CREATE INDEX idx_case_records_record ON case_records (record_id);
