# Decisions

- `getSiteSummary` counts `capturedPages` (pages with at least one complete
  capture) in SQL, so the MCP line does not depend on the page limit of the
  answer. `GET /v1/sites/{host}` returns it too, documented as on
  `SiteListItem`.
- The sitemap line comes from `settings.lastCheck` and is left out when
  there is no check, or the check could not read the sitemap, as the
  dashboard falls back to plain page and capture counts.
- The line is separate from the first one, so tools that read the first
  line keep working.
- The dashboard still counts captured pages from the pages it loaded; it is
  unchanged.
