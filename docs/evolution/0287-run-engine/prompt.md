# Prompt

The run engine under schedules (2026-12-24), PR 2 of the spec for schedules,
crawls and change notifications. PR 1 of that spec, a corrected comparison
cell, is dropped, because PR 3 (phase 0288) replaces the cell.

- `migrations/0031_crawls.sql`: the tables `crawls` and `crawl_pages` and
  `captures.crawl_id`, complete from the start, although this phase uses only
  the columns for lists. The crawler of a later phase builds on them.
- `src/crawls.js` with `createCrawl`, `advanceCrawls` and `choosePages`. A due
  schedule creates a run whose pages wait in D1. Once a minute WRL starts as
  many of them as the account's pace, the 10 starts a minute per host and the
  slots for all accounts allow. Accounts take turns, and so do the runs of one
  account.
- A run captures as many pages as the quota covers and leaves the rest out.
  Pending captures count as used (`quotaRoom`, also for site checks). A run
  never exceeds the free captures.
- The next run is skipped only while pages of the run before still wait to be
  started; the skip is counted.
- `lastRun` in a schedule. Retention of finished list runs (30 days), account
  deletion and schedule deletion.
- `max_concurrency` of the capture queue 10 to 30, on staging 2 to 4.
  `CRAWLS_PAUSED` stops all starts.
- Overlapping ticks, an exception in one page, D1 limits and queue messages
  from before the deploy must not break a run.
