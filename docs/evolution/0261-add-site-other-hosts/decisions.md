# Decisions

- `previewSiteSitemap` returns `topOtherHost`, the most frequent host among
  the URLs it leaves out (ties by name), null when there are none.
- `sites_sitemapLead`: no page on the host -> "The sitemap lists 312 pages,
  none of them on example.com. For WRL a site is one host name. Did you mean
  www.example.com?" with a "Use www.example.com" button that fills the field
  and reads again; no page at all -> "The sitemap lists no pages."; some on
  other hosts -> "4 more are on other host names and are left out."
- `sites_dailyNote` follows the quote when the first run takes every page;
  otherwise the rest note (#556) already names the daily check. A checkbox
  was left out to keep the form at one decision.
- `sites_checkSummary` covers the same host cases and names the most common
  left-out reason in brackets.
