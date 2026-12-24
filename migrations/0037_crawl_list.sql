-- Phase 0294: the signed list of a crawl. How often WRL tried to make it, so that
-- a list that ends the tick each time waits behind the others and is given up, and
-- the index each tick finds the next one with. Additive: the code before runs with it.
ALTER TABLE crawls ADD COLUMN list_tries INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_crawls_list ON crawls (list_tries, finished_at) WHERE manifest_state = 'due' AND finished_at IS NOT NULL;
