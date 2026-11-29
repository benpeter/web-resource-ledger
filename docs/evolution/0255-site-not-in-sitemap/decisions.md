# Decisions

- `runSiteCheck` compares the pages with a complete or pending capture with
  the sitemap's URLs on the host and records `notInSitemap` (sorted, up to
  100, like `leftOut`) and `notInSitemapCount` in `lastCheck`. No migration:
  `lastCheck` is JSON.
- Both are null when the sitemap was cut off (`sitemapTruncated`): pages past
  the limit would look removed.
- Dashboard: a flag, not a state, since such a page can still be On record or
  Failed. The row's meta line ends with "not in the sitemap"; a filter
  "Not in the sitemap (N)" appears when the last check named any (`+` when
  it named more than the 100 kept).
- The `site.check_complete` webhook payload is unchanged.
