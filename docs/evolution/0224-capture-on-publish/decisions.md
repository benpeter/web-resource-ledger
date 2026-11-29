# Decisions

- Settings live in a new `sites` table (migration 0023), one row per account
  and host, created by `PUT /v1/sites/{host}` or by creating a hook. Sites
  without settings stay a view over captures, as in 0222.
- At most 10 sites with settings per account. `maxCapturesPerCheck` 1..1000
  (default 100), `hookDelaySeconds` 0..600 (default 60), the sitemap must be on
  the site's own host.
- The hook URL carries its secret (`wrlh_` and 32 random bytes, base64url),
  so a CMS that can only call a URL can use it. WRL stores only its SHA-256
  hash, shows the URL once, and a new hook replaces the old one.
- `POST /v1/hooks/site/{token}` takes JSON `urls`, IndexNow `urlList` or one
  URL per line, up to 100 URLs, 256 KB, 60 calls per site per hour. URLs of
  other hosts are rejected one by one, not the whole call. A body without URLs
  asks for a site check.
- Hook captures wait `hookDelaySeconds` so caches and CDNs serve the new page,
  then run at the account's capture rate. A URL captured in the last 2 minutes
  is skipped, so a CMS that fires twice doesn't capture twice.
- A site check reads up to 5,000 URLs and 50 child sitemaps and captures
  pages without a capture, up to `maxCapturesPerCheck`. Requested checks run
  from the minute cron at most once per 5 minutes per site; daily checks once
  every 24 hours. Edited pages are not found from `lastmod` yet: a hook call
  that names them captures them.
- `captures.source` records `publish` or `check` for these captures.
- No ownership check of the host: captures of any public page are already
  allowed, and the hook only captures pages of the host it belongs to.
