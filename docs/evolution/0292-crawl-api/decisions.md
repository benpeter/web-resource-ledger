# Decisions

- **Links are read from the stored HTML, by the queue consumer.** The page is not
  fetched twice, and the signed bundle shows which links it had. `links_read` ends
  the same transaction that adds the pages, so a message that is delivered twice, or
  a tick that does the consumer's work, adds nothing twice.
- **A page that was found is checked by a tick, not by the consumer.** It waits as
  `queued` with the reason `unchecked`. A slow robots.txt or DNS server would
  otherwise hold up the capture queue. The address is checked again when the page
  starts, because DNS can change in between.
- **No regular expression from robots.txt.** Patterns with many `*` can take a
  regular expression minutes. `robotsAllows` compares them with its own matcher and a
  budget of steps, per page, per crawl and per tick. A page that would exceed the
  budget counts as forbidden.
- **The sitemap reader got the same treatment.** Its regular expression took 6 seconds
  on a file made for it, and more on a larger one. It now reads with `indexOf`, 62 ms
  for the worst 5 MB we could write. Site checks and `POST /v1/sitemap` had the same
  problem and are fixed with it.
- **`maxPages` + 10,000 stored pages.** The rest is counted in `notListed`. The count
  can include a page more than once, because knowing that would mean storing it.
- **The rules of robots.txt are in KV, not in D1.** They can have 500 KB per host, and
  each tick reads the row of an active crawl.
- **A crawl waits, a run of a schedule doesn't.** Without captures left a crawl gets
  the status `waiting` for up to 7 days. The time it waited doesn't count toward its 7
  days of running, so it can take 14 days in all. A run of a schedule ends at once,
  because the next one comes anyway.
- **Cancel shows the final status at once**, also while captures finish. The row keeps
  `running` until then, so the engine can still take over their results.
- **`GET` needs the scope `read`**, like cases and records. The estimate needs
  `capture`, because it makes WRL read files of another site.
- **One estimate module.** The crawl uses `src/estimate.js` of phase 0288 for the free
  captures and the price. The field stays `minutes`, as in the spec. `minutesPerRun`
  is for schedules, and a crawl started by hand has one run. Scheduled crawls (PR 8)
  use `estimateSchedule` with `atMost: true`.
- **At most 100 hosts are looked up when a list is saved**, as for a schedule. A Worker
  may make 10,000 requests per call, and a list can have 10,000 hosts. The queue
  consumer checks each address before its capture.
- **Fields of the spec that aren't in the answer yet:** `compared` (scheduled crawls,
  PR 8), `manifestUrl` and `verifyUrl` (signed list, PR 7), `dashboardUrl` (PR 6) and
  the filter `change` on the pages (PR 8). A field that is always null tells nobody
  anything, and adding a field later breaks nothing.
- **Reasons beyond the spec:** `not_public`, `host_limit` (1,000 hosts in a crawl),
  `account`, `no_result` and `not_started`. Each says something else than the ones in
  the spec, and the user reads them.
- **Docs that said "WRL doesn't follow links" are corrected here**, and not in PR 6,
  because they would be wrong as soon as this is live. The page about crawls comes with
  the dashboard, as in the spec.
