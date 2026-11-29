# Decisions

- `GET /v1/sites` gains `capturedPages` (distinct URLs with a complete
  capture, one more `COUNT(DISTINCT ...)` in the existing query) and
  `sitemapPages` (`lastCheck.pagesRead` of the site's settings, null without
  a check or when the last check could not read the sitemap). `pages` keeps
  its meaning, so existing clients see no change.
- The list row: "36 pages in the sitemap · 2 captured" after a check, as the
  site page writes it; otherwise "7 pages captured · 7 captures". The
  dashboard falls back to `pages` when an older API has no `capturedPages`.
- MCP `list_sites` adds a "sitemap: N pages, M captured" line under the
  kept-current line of sites with a check.
- "Changed (N)" counts pages with more than one version, as the filter does.
- After loading older changes, the first new line gets `tabindex=-1` and
  focus, whether or not the button stays.
