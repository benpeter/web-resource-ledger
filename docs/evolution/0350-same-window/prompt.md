# Prompt

From the brief for builder K, persona tests, PR 1 (2026-12-25): only like is
compared with like.

- A capture made at 390x844 between two at 1280x720 wrote two false versions into
  a site's history ("1 / of 2" became "1 / of 4"). Compare a capture with the last
  complete one of the same window size, count versions per size, and say in the
  page history which window a capture had when it isn't the usual one. A capture on
  which the site refused WRL or showed only a login is no version either (look at
  what src/capture-warnings.js already knows).
- Look at every place that compares: change detection, versions on the site page,
  changes API and MCP, change emails, crawl comparison.

The finding (persona "agency", number 4): four captures of a shop's home page, two
of them at 390 x 844, were "4 captures, 4 versions". "Changed on 25 December" was a
false statement about a client.
