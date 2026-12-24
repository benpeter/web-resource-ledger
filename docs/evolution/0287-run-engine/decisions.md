# Decisions: run engine under schedules

The accepted spec set the design: work waits in D1, at most 20 slots, accounts take turns, a run captures what the quota covers. These are the decisions made while building it.

## The claim creates the capture

The spec claims a page first and creates the capture after that. Both are now one transaction. A Worker that stops between the two steps would leave a page in progress without a capture, and for a moment the capture would be missing from the count of pending ones.

## The quota is part of the claim

`quotaRoom` is read once per account and tick. Two ticks that overlap, or a person who starts captures at the same time, could then both use the last free captures. So for accounts with a monthly limit the claim itself counts completed and pending captures again. A test runs three ticks at once with five captures left. Without the check in the claim, six were started.

A capture that completes is counted a few milliseconds later (`incrementUsage` runs after `completeCapture`). In between it is neither pending nor counted. The claim therefore also counts captures completed in the last five seconds. If that refuses a page wrongly, the page stays queued and starts in the next tick.

Captures that a person starts are still checked against completed captures only (`checkQuota`). Changing that would refuse requests that work today, and the brief is about runs.

## Pausing stops the run

The spec says what deleting a schedule does to its run and leaves pausing open. With up to 10,000 pages coming in the next phase, a run can take most of a day. Someone who presses Pause to stop the cost would go on paying. So pausing leaves out the pages that haven't started, as deleting does.

## A cancelled run stays "running" until its captures are done

The status changes to `cancelled` or `stopped` when the last capture in progress ends. The reason is stored at once in `end_reason`. This way one query on active runs settles all pages, and slots stay counted while captures run.

## A run ends after 7 days

The spec has `time_limit` for crawls. It applies to runs of schedules as well, because the skip rule would let a run that never ends block its schedule for good.

## Retention finds list runs without the schedule

Deleting a schedule sets `crawls.schedule_id` to NULL, so its runs look like one-off lists. The retention job takes lists without a `manifest_state`. Only one-off crawls and lists get a signed manifest. The crawler phase has to keep it that way: it must set `manifest_state` for each one-off list, also for cancelled ones, or the job deletes them after 30 days.

## Indexes are named in the statements

`EXPLAIN QUERY PLAN` on 40 runs showed that SQLite read all runs, and all pages of all runs, every minute. With one schedule that runs every minute that is 43,200 more rows each month. The statements of a tick name their index, and a test explains every statement of a tick and refuses full scans.

## Started pages use the time of the tick

`started_at` is the scheduled time of the tick, not the clock. The pace counts starts of the last 50 seconds. So a tick that Cloudflare delivers twice sees its own starts, and the next minute is free again even if it comes a little early.

## Left out of this phase

- `waiting` for one-off crawls without quota, `compared`, manifests: nothing creates one-off crawls yet.
- Slowing a host down after HTTP 429 or 503, and stopping after five refusals in a row: they belong to the crawler. For runs of schedules only the limit of 10 starts a minute per host applies.
- The queue consumer doesn't read `crawlId`. The message has it, for the crawler.
