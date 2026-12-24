# Outcome

`POST /v1/crawls` captures a website by following its links, or a list of up to
10,000 pages. The routes for the estimate, the list, one crawl, its pages and cancel
are there, and `GET /v1/captures` has the filters `crawl_id` and `changed`. The
dashboard, the email, the page about crawls, the signed list and the MCP tools come
later (PR 6 to PR 8 of the spec).

## What changed

- `src/links.js` reads the links of a stored page, `src/robots.js` reads and compares
  robots.txt, `src/crawl-urls.js` knows which addresses are the same page, which are in
  scope and which are left out, `src/site-refusal.js` tells whether a site refused WRL.
- `src/crawl-discovery.js` finds the pages of a crawl. `src/crawl-store.js` has the
  queries and the shape of the answers. `src/crawl-settings.js` checks a request.
  `src/crawl-routes.js` has the routes.
- `src/crawls.js`, the engine of phase 0287: page limit, pace per host with
  `Crawl-delay` and slow-down, waiting for captures, cancel.
- `src/estimate.js` also estimates crawls.
- The queue consumer reads the links after a capture of a crawl.
- `src/sitemap.js` reads without regular expressions that a file can make slow.
- Captures of a crawl have the source `crawl`. Page history names it.
- `openapi.yaml`, content policy on both pages, limits, scopes, log events, and the
  docs that said WRL doesn't follow links.

No migration: the tables came with 0031.

## Commits

- Tests first: b2ce2b34, fb0d9e12, 95cf36a4, eb2d8ad7, a3c4dca7, 23bc0438, 3c3bc751,
  5d4e8a74.
- Code: 5d010d7e, 0d13cd36, 26a8c485, a084b9ad, 8bf33e7a, 48063624, 40cdeb1f,
  b76b7bd1, 9be86af3.
- Crawl in a real browser: 9dff58ab.

## Surprises

- **The sitemap reader could be stopped by a file.** The regular expression for `<loc>`
  took 6 seconds on a small file made for it. This was live: `POST /v1/sitemap` and
  site checks read any address. It is fixed here.
- **A list with 10,000 hosts would have needed 20,000 DNS requests**, twice what a
  Worker may make. The merge with phase 0288, which had solved it for schedules, showed
  it. The crawl does the same now.
- **`waitingUntil` could name a time after the end of the crawl.** A crawl that waits
  for a second time ends 14 days after its start. Found while writing the API
  description.
- **The cron of a test has to be the one in `src/crons.js`.** The integration test sent
  `* * * * *`, the Worker compares with `*/1 * * * *`, and nothing happened, without an
  error.
- **`vi.mock` does nothing for modules inside the Worker.** `node:dns` in workerd asks
  a DNS server with `fetch`, so the integration test answers that request.

## Verified

- `test/crawl.test.js` has 80 tests on the real schema. They cover the 13 cases of the
  spec and ticks and consumers that overlap. Four of the conditions in the SQL were
  taken out one at a time, and a test failed each time.
- `test/integration/crawl.test.js` crawls a small site with the Worker's own handlers
  and a real Chromium: links, a redirect, a robots.txt rule, a page that answers 404,
  a link that a script added, and a page only the sitemap names.
- Not tested: a deployed Worker, a site with thousands of pages, and real DNS.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private tracker:

- The page list of a crawl stays as long as the account: up to `maxPages` + 10,000
  rows. Watch the size of `crawl_pages`.
- PR 6: the `hashchange` listener in `src/ui/ui-shell.js` calls `route()` while the
  sign-in check, the terms or the welcome page is on screen, and a view then throws.
  Seen by the coordinator; goes in with the crawls views.
- PR 6: the landing page names Webrecorder for "a site that has no sitemap". A crawl
  does that now, apart from replay.
