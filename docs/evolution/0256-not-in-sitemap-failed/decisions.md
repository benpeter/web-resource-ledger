# Decisions

- New `listSiteUrls` in `src/db.js`: every URL of the host with a capture of
  any status. `runSiteCheck` compares it with the sitemap for
  `notInSitemap`; `listLatestCaptureTimes` stays as it is for new and changed
  pages, where a failed page should count as not captured.
- Docs say "pages with captures (failed ones too)" instead of "on record".
