# Decisions

- No sites table yet: sites and pages are one grouped query over `captures`
  (index `(tenant_id, host, url, created_at)` from 0220). A window function
  picks the latest capture per URL for the state. Fine for the few thousand
  pages per site WRL sees; a pages table updated on completion can come when a
  site outgrows it.
- `versions` = 1 + complete captures with `text_changed = 1` (0022). Captures
  from before 0022 have no text level, so a page captured many times before
  November 2026 shows one version until it is captured again. No backfill.
- States need no sitemap: on_record, capturing, failed, quarantined,
  error_status (render.httpStatus >= 400), partial. `not_captured` is in the
  site totals with 0 until site checks read sitemaps (PR 5).
- The host is the key in the path; no `site_` ID. Pages are paged by URL
  cursor (`after`), 1,000 per answer by default, 5,000 at most.
- `hostOf`/`parseHost` moved to `src/host.js` so `db.js` and `sites.js` can
  both import it without an import cycle; `sites.js` re-exports them.
- MCP: `list_sites` and `list_site_pages`; `getSite` stays out of MCP since
  `list_site_pages` starts with the same totals.
