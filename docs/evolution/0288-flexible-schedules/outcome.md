# Outcome: flexible schedules

A schedule can run every minute, have up to 10,000 URLs, and an account can have as many schedules as it wants. Before saving, WRL says how many captures that makes and what it costs.

## What changed

- `src/estimate.js` with `estimateSchedule` and `runsInDays`. `POST /v1/schedules/estimate`. Creating and changing a schedule returns `estimate` too.
- `src/cron.js`: the check for 60 minutes is gone. `src/schedules.js`: 10,000 URLs, 1 MB body, one lookup per host. `src/db.js`: no default limit, `limit` is `null`, `urlCount`, accounts take turns.
- Dashboard: frequencies from every minute to weekly, the next runs, the cost, the last run of each schedule, one address per line in a larger field.
- MCP: `max_cost_eur`, the cost in the answers, the last run in `list_schedules`.
- `lastRun.endReason` says why a run ended.
- API reference, docs, landing page and comparison pages have the new limits.

There is no migration. The tables of phase 0287 are enough.

## Changes for API clients

- `limit` in `GET /v1/schedules` is `null` unless the operator set a limit. It was 10.
- `urls` in that list stops at 100 per schedule.
- A cron expression that runs more than once an hour was answered with 400 and is now accepted.

## Found on the way

- The form could show the cost of a frequency that was picked and changed back while the request was still running. Saving was protected, the text was wrong. A late answer is now dropped.
- With 1,200 URLs in the edit form, the list from `GET /v1/schedules` would have saved only the first 100. The form loads the schedule itself before it opens.

## Verified

- `test/schedule-estimate.test.js` has the cost table of the spec, the difference for a second schedule, runs that can't happen, and the count of runs compared with stepping through all of them.
- The form in Chromium at 390 and 1280 px against a stub API: estimate, two presses, editing a schedule of 1,200 URLs.
- Not tested: a deployed Worker, a list of 10,000 URLs through the whole pipeline, the texts with a screen reader.

## Backlog changes

- Done: "Watch lists / bulk monitoring".
- Nothing added, no tier changed.
