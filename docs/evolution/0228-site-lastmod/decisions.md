# Decisions

- A page is changed when its sitemap `<lastmod>` is later than its latest
  complete or pending capture. Comparing with the capture time needs no new
  column: once the page is captured again, its capture is newer than the
  lastmod and the next check leaves it alone.
- A date without a time counts from the start of that day in UTC. An edit
  made later on the day of a capture waits for the next date, but a capture
  never repeats in a loop.
- A check takes new pages first, then changed ones, most recently changed
  first, within `maxCapturesPerCheck`.
- `allStamped` is true when more pages changed than one check takes and more
  than half of the sitemap's pages: a sign that the sitemap stamps every page
  with the build time. The dashboard then suggests naming pages in the hook.
- The dashboard marks pages on record that the last check left for later as
  Out of date, from `lastCheck.leftOut` (up to 100 URLs). The plan's "Not in
  the sitemap" state and "Recapture all pages every N days" are left for
  later.
