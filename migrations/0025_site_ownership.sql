-- Sites PR 13: proof that the account controls a site, by a file at
-- /.well-known/wrl-site-verification.txt or a DNS TXT record at _wrl.{host}.
ALTER TABLE sites ADD COLUMN ownership_token TEXT;
ALTER TABLE sites ADD COLUMN ownership_verified_at TEXT;
ALTER TABLE sites ADD COLUMN ownership_method TEXT CHECK (ownership_method IN ('file', 'dns'));
ALTER TABLE sites ADD COLUMN ownership_checked_at TEXT;
ALTER TABLE sites ADD COLUMN ownership_failures INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sites ADD COLUMN ownership_error TEXT;
CREATE INDEX idx_sites_ownership_due ON sites (ownership_checked_at) WHERE ownership_verified_at IS NOT NULL;
