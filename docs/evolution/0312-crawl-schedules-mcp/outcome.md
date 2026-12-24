# Outcome

A schedule can crawl a whole website. After each run WRL says which pages are new,
changed or gone, in the dashboard, the API, the webhook and the emails. Agents can start,
follow and cancel crawls.

## What changed

- `src/crawl-compare.js`: `compareRuns()` compares each run with the run before. It
  writes `crawls.compared` and `crawl_pages.change`, and nothing else does.
- `crawl` in schedules (`src/schedules.js`, `src/crawl-settings.js`), and the scheduler
  starts a crawl with it. The estimate counts the page limit for each run.
- `change` filter and `compared` in the crawl routes, `compared` in `lastRun`.
- New and gone pages in the change emails (`src/change-emails.js`).
- MCP: `start_crawl`, `get_crawl`, `list_crawls`, `cancel_crawl`, `crawl` in the schedule
  tools, `crawl_id` and `changed` in `list_captures`.
- Dashboard: **A website, by following its links** in the schedule form, **Put on a
  schedule** on the page of a crawl, **Runs** in the list of schedules, filters for new,
  changed and gone pages.
- `migrations/0034_schedule_crawl.sql`: `schedules.crawl`, `crawls.pages_notified_at` and
  two indexes. `crawls.compared` and `crawl_pages.change` are there since 0031.
- Docs: a section in `schedules.md`, the tools in `mcp.md`, a part in
  `change-notifications.md`, rows in `limits.md`, the landing page and the comparisons.

## Commits

- Tests first: 29be7db7 (server and MCP), c6443139 (dashboard).
- Code: e65dc390, 7e3e1a8e.
- Later tests: 2ebae47d (real browser), b456eaa9 (10,000 pages).

## Surprises

- **"Gone" is harder than "new".** The spec asks for two runs that saw the whole site.
  That is not enough: one page that fails to load would make everything below it gone.
  So the page that had the link must be readable, or be gone itself.
- **The text of the last capture is compared after the run has ended.** So the
  comparison waits one tick, and the signed list and the emails wait for it.
- **Two tests of the run engine failed only in the full run.** One expected the exact
  fields of `lastRun`. The other forbids scans and didn't know the index of the runs
  that wait for an email. That index has only those runs, so the test allows it.
- **D1 binds numbers as REAL.** In the test with 10,000 pages, addresses built in SQL from
  a bound number ended in `.0`, and every page looked new and gone.

## Verified

- `test/crawl-schedules.test.js` (41 tests), `test/crawl-mcp.test.js`, and new cases in
  `test/page-change-emails.test.js`, `test/crawl-manifest.test.js`, `test/ui-crawls.test.js`
  and `test/ui-schedules.test.js`.
- Four comparisons, three of them with 10,000 pages in the run, take less than half a
  second together on a laptop.
- `test/integration/crawl.test.js`: a schedule crawls a small site twice with a real
  browser. The second run finds one new page, one changed and two gone.
- The schedule form, the list of schedules and the page of a run in Chromium at 390, 820
  and 1280 px: nothing wider than the window.
- Not tested: a deployed Worker, and the MCP tools with a real agent.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private tracker:

- The signed list of a run could name the new, changed and gone pages. It has the
  captures only, so the comparison is not signed.
- `packages/verify` needs no change for this phase.
