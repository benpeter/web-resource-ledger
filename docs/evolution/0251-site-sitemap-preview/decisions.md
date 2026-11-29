# Decisions

- New `POST /v1/sites/{host}/sitemap` (capture scope, it fetches external
  URLs) with `previewSiteSitemap` in `src/site-check.js`: the same
  `readSitemap` limits as a check, host filter, counts only (no URL list).
- It creates no settings and shares the per-minute `sitemap` rate limit with
  `POST /v1/sitemap`.
- Add a site quotes `newPages` (pages without a capture), says how many are
  captured already, and shows no capture button when none are new.
- MCP: excluded (agents use `read_sitemap`).
