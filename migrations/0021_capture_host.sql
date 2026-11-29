-- Sites (phase 0220): a site is an account's captures of one host, http and
-- https together. host is the URL's host in lower case, punycode, with a port
-- only when it is not the default, and without a trailing dot (src/sites.js
-- hostOf). Stored URLs are WHATWG-serialised (lower-case host, punycode, no
-- default port), so the backfill can take the text between "://" and the next
-- "/" and drop a trailing dot.
ALTER TABLE captures ADD COLUMN host TEXT;

UPDATE captures SET host = rtrim(substr(substr(url, instr(url, '://') + 3), 1, instr(substr(url, instr(url, '://') + 3) || '/', '/') - 1), '.') WHERE host IS NULL;

CREATE INDEX idx_captures_tenant_host_url
  ON captures (tenant_id, host, url, created_at);
