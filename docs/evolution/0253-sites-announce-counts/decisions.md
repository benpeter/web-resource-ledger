# Decisions

- New `sites_announceCounts(site, lastCheck)` in `src/ui/ui-sites.js` reads
  `sites_summaryCounts` and puts commas in place of the `·` separators, so
  the header and the live region cannot drift apart again.
- `sites_summaryCounts` uses `sites_attentionText` instead of building the
  same phrase inline.
