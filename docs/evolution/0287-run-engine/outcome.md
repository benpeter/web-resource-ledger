# Outcome: run engine under schedules

A due schedule no longer sends all its URLs to the capture queue at once. It creates a run in D1, and the minute cron starts the pages: 10 a minute per account, 10 a minute per host, 20 at the same time over all accounts.

## What changed

- `migrations/0031_crawls.sql`: `crawls`, `crawl_pages`, `captures.crawl_id`. Complete for the crawler that follows.
- `src/crawls.js`: `createCrawl`, `advanceCrawls`, `choosePages`.
- `src/scheduler.js` only creates runs.
- `quotaRoom` in `src/quotas.js` counts pending captures as used. Runs and `capturePages` (site checks, publish hook) use it.
- Schedules have `lastRun`.
- Pausing or deleting a schedule stops the pages that wait. Deleting an account removes its runs.
- The weekly retention job deletes runs of lists 30 days after they ended.
- The capture queue has 30 consumers instead of 10, staging 4 instead of 2. `RUN_SLOTS` and `CRAWLS_PAUSED` are new variables.

## Found on the way

- A capture whose address was refused, or whose host was gone, was acknowledged in the queue and stayed `pending` for a day. It would have held a slot for 90 minutes and counted toward the quota for a day. It now fails with the reason. A host that doesn't resolve is retried first, because a lookup can fail for a moment.
- Two limit emails could go out when two schedules of an account ran out of quota in the same tick: the note that the email was sent is checked and written in two steps. The emails of a tick now go out one after the other.
- `found` is logged as true or false by the schedule events. The number of pages is logged as `pages`, because Coralogix keeps one type per field.

## What users notice

- Captures of a list with more than 10 URLs are spread over some minutes.
- A run that doesn't fit into the quota captures the first URLs. It used to be skipped.
- One schedule in production, so few people will notice either.

## Verified

- 43 tests in `test/crawl-engine.test.js` through `worker.scheduled()` on the real schema. Four protections were removed one at a time (quota in the claim, the claim itself, the pace of a repeated tick, the isolation of a page error); each time a test failed.
- Query plans of a tick on 40 runs with 100,000 pages.
- Not tested: a deployed Worker with real browsers and 30 consumers.

## Backlog changes

- Added: raise `RUN_SLOTS` when `crawl.backlog` shows up often.
- Nothing resolved, no tier changed.
