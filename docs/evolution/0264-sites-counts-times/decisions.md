# Decisions

- `sites_capturedPages` counts the page list rows with `captures > 0`;
  `sites_summaryCounts` takes it as an optional third argument (the old
  fallback is `site.pages`) and adds "N not in the sitemap" from
  `lastCheck.notInSitemapCount`. The live region follows.
- The Sites list keeps its counts; it has no sitemap numbers.
- `formatDatetime` in the capture view formats in UTC and appends "UTC".
- `sites_atWhen` writes the asked day with `sites_formatDate`; with no
  capture before it, the answer reads "by the end of Nov 10, 2026 (UTC)".
