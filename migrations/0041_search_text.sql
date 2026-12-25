-- Find captures by words on the page (phase 0338).
--
-- search_texts: one row per different page text of an account, however many
--   captures have it. captures.text_hash is the way to the captures.
-- search_index: the words of these texts, rowid = search_texts.id. Without a
--   copy of the text (content=''), which stays in R2. `tenant` holds one word
--   made from the tenant ID, so a search never reads another account's entries.
-- The triggers take a text out when its last capture is gone, whatever deletes
--   it: retention, a deleted account, or a hand-written DELETE.
CREATE TABLE search_texts (
  id        INTEGER PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  text_hash TEXT NOT NULL,
  UNIQUE (tenant_id, text_hash)
);

CREATE VIRTUAL TABLE search_index USING fts5(
  tenant, text,
  content='', contentless_delete=1,
  tokenize='unicode61 remove_diacritics 2'
);

CREATE INDEX idx_captures_tenant_text_hash ON captures (tenant_id, text_hash) WHERE text_hash IS NOT NULL;

CREATE TRIGGER captures_leave_search AFTER DELETE ON captures WHEN old.text_hash IS NOT NULL
BEGIN
  DELETE FROM search_texts
  WHERE tenant_id = old.tenant_id AND text_hash = old.text_hash
    AND NOT EXISTS (SELECT 1 FROM captures WHERE tenant_id = old.tenant_id AND text_hash = old.text_hash);
END;

CREATE TRIGGER search_texts_leave_index AFTER DELETE ON search_texts
BEGIN
  DELETE FROM search_index WHERE rowid = old.id;
END;
