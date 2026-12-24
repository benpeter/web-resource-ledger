# Outcome

Built 2026-12-24 on `feat/change-notifications`, on top of
`feat/flexible-schedules`. Tests first (f4d67c03), then the code (ba38eda7).

## What works

- `src/change-notifications.js`: after each finished capture, `reportChange`
  compares it with the version that was reported last and reports another text,
  an error or a page that is back.
- `src/change-watches.js`: settings per schedule, site and page with
  `minWords`, `ignoreNumbers`, `ignoreSelectors` and `muted`, at
  `/v1/change-notifications` and as `changeNotifications` in schedules.
- The webhook event `capture.changed`, with or without a setting.
- `migrations/0035_change_notifications.sql`, retention of 90 days, deletion of
  accounts, schedules and settings.
- Docs: webhooks, schedules, limits, data retention, authentication, the API
  description and `docs/INTERNALS.md`.

Nothing changes for an account that sets nothing and subscribes to nothing. The
queue consumer makes three more small D1 queries per capture for it.

## What was tested

- `test/change-notifications.test.js`: the rules on real D1 and R2, the routes,
  retention and deletion.
- `test/integration/change-notifications.test.js`: a page of the local test
  server, captured three times through the queue consumer with a real browser.
  The price on it changes, a clock is left out, and the webhook gets one
  `capture.changed`.

Not tested: a deployed Worker.

## Found on the way

- The rule of the spec would have hidden a change from a schedule when somebody
  captured the page by hand in between (see decisions).
- The comparison of a page that was replaced entirely took 5 seconds of CPU
  time. It is one second for notifications now.

## What PR 8 of the spec has to add

New and gone pages of a scheduled crawl. `change_events` has no kind for them
on purpose: they are properties of a run, not of a capture. PR 8 writes
`crawl_pages.change` and `crawls.compared`, which exist since migration 0031.
The email sender reads them from there (phase 0311).

## Backlog changes

- `docs/backlog.md`: "Schedule-specific webhook events" is done as far as a
  schedule reports changes: `capture.changed` names the schedule and the run.
  The item stays for events about runs.
- No other changes.
