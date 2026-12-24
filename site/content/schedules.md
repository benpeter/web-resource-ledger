---
layout: layouts/doc.njk
title: Scheduled Captures
description: Automate recurring captures with cron-style schedules. WRL runs each schedule at its configured interval and submits a new capture automatically.
---

# Scheduled Captures

Scheduled captures let you automate recurring snapshots of a URL, or of a list of up to 100 URLs (a watch list). Define a cron expression, and WRL will submit a new capture at each interval without any polling or manual intervention.

Each scheduled run submits a standard capture and counts against your monthly quota. The capture artifacts, verification, and audit trail work exactly the same as manually submitted captures.

## Prerequisites

- An API key with `capture` scope. See [Authentication](/authentication/).

---

## Create a schedule

Send a `POST /v1/schedules` request with the URL, a human-readable name, and a cron expression.

```bash
curl -X POST https://api.webresourceledger.com/v1/schedules \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://example.com",
    "name": "Daily homepage capture",
    "cron": "0 0 * * *"
  }'
```

The response is `201 Created` with the new schedule record.

```json
{
  "id": "sch_a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4",
  "url": "https://example.com",
  "urls": ["https://example.com"],
  "name": "Daily homepage capture",
  "cron": "0 0 * * *",
  "paused": false,
  "qualifiedTimestamp": null,
  "nextRunAt": "2026-04-01T00:00:00.000Z",
  "lastRunAt": null,
  "lastCaptureId": null,
  "lastCaptureStatus": null,
  "createdAt": "2026-03-23T10:00:00.000Z"
}
```

Save the `id` — you will use it to retrieve, change or delete the schedule.

`urls` lists every URL the schedule captures; for a schedule of one page it holds that one URL.

In the [dashboard](https://api.webresourceledger.com/ui#/schedules), the **Create new schedule** form does the same. A capture's page links to that form with the capture's URL filled in (**capture it on a schedule**), and when a capture finishes in an account that has no schedules yet, the captures list offers the same link once.

---

## Watch several URLs

A schedule can capture a list of pages on every run, for example the terms, privacy and pricing pages of a site. Send `urls` instead of `url`, with 1 to 100 URLs:

```bash
curl -X POST https://api.webresourceledger.com/v1/schedules \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "urls": [
      "https://example.com/terms",
      "https://example.com/privacy",
      "https://example.com/pricing"
    ],
    "name": "Policy pages daily",
    "cron": "0 6 * * *"
  }'
```

Each run makes one capture per URL, and all of them carry the schedule's ID, so `GET /v1/captures?schedule_id=...` lists them. A run starts up to 10 captures a minute, so a list of 25 URLs takes about three minutes. Change detection compares each capture with the earlier captures of the same URL. In the schedule record, `url` is the first URL of the list and `lastCaptureId` the capture of the last one.

Every URL is checked like `url`, and a URL listed twice is refused. Each URL counts against your monthly quota on every run: three URLs captured daily use about 90 captures a month. In the dashboard, put one URL per line in the URL field.

---

## Choose qualified timestamps

The captures of a schedule follow your account setting for [qualified (eIDAS) timestamps](/legal-evidence/#turn-on-qualified-timestamps). To decide it for one schedule, send `qualifiedTimestamp` when you create or change it: `true` for a qualified timestamp on every capture, `false` for none, `null` to go back to the account setting.

```bash
curl -X PATCH https://api.webresourceledger.com/v1/schedules/sch_a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4 \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"qualifiedTimestamp": true}'
```

The change applies from the next run. The schedule's record has the stored value, `null` when it follows the account. The first 50 qualified timestamps each month are free, then they cost €0.10 each. In the dashboard, the same choice is the **Qualified Timestamps (eIDAS)** list in the form for a new schedule and under **Edit**: use the account setting, always or never.

---

## List schedules

```bash
curl https://api.webresourceledger.com/v1/schedules \
  -H "Authorization: Bearer YOUR_API_KEY"
```

```json
{
  "data": [
    {
      "id": "sch_a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4",
      "url": "https://example.com",
      "urls": ["https://example.com"],
      "name": "Daily homepage capture",
      "cron": "0 0 * * *",
      "paused": false,
      "qualifiedTimestamp": null,
      "nextRunAt": "2026-04-01T00:00:00.000Z",
      "lastRunAt": "2026-03-31T00:00:00.000Z",
      "lastCaptureId": "cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
      "lastCaptureStatus": "complete",
      "lastRun": {
        "crawlId": "crl_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
        "status": "complete",
        "startedAt": "2026-03-31T00:00:00.000Z",
        "finishedAt": "2026-03-31T00:01:00.000Z",
        "counts": { "found": 1, "queued": 0, "capturing": 0, "captured": 1, "failed": 0, "leftOut": 0 },
        "changed": 1,
        "skippedStarts": 0
      },
      "changeSummary": {
        "changed": true,
        "previousCaptureId": "cap_f6e5d4c3b2a1f6e5d4c3b2a1f6e5d4c3",
        "html": { "changed": true, "additions": 12, "deletions": 3 },
        "screenshot": { "changed": true },
        "headers": { "changed": false, "changes": 0 },
        "text": { "changed": true }
      },
      "createdAt": "2026-03-01T10:00:00.000Z",
      "updatedAt": "2026-03-31T00:00:12.000Z"
    }
  ],
  "limit": 10
}
```

`limit` is how many schedules your account can have (see [Schedule limits](#schedule-limits)). `lastCaptureId` and `lastCaptureStatus` reflect the most recent run (for a watch list, its last URL). `lastCaptureStatus` is `pending` while that capture runs, then `complete` or `failed`. It is `skipped` when the run was skipped because the monthly quota was used up, and `blocked` when every URL was flagged as unsafe. Use `lastCaptureId` to retrieve the full capture record or verify the artifact. `changeSummary` says what changed in that capture compared with the previous capture of the same URL: whether the page's text changed, lines added and removed in the HTML, whether the screenshot differs, and how many response headers changed. The dashboard's Changed and Unchanged badges follow the text. It is `null` until there are two captures to compare, and only the list fills it in.

`lastRun` is the newest run with all its pages: how many wait to be started (`queued`), are being captured, are done, failed or were left out, and how many have another text than in the capture before (`changed`). Its `status` is `running`, then `complete`. It is `stopped` when pages were left out because the quota was used up, and `cancelled` when you paused the schedule before all pages were started. WRL keeps these numbers for 30 days after a run; the captures stay.

To see only captures triggered by a specific schedule, add the `schedule_id` filter when listing captures:

```bash
curl "https://api.webresourceledger.com/v1/captures?schedule_id=sch_a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4" \
  -H "Authorization: Bearer YOUR_API_KEY"
```

---

## Edit, pause or resume a schedule

Send only the fields you want to change. `url`, `urls` and `cron` go through the same checks as when you create a schedule. `urls` replaces the whole list; `url` turns a watch list back into a schedule of one page.

```bash
curl -X PATCH https://api.webresourceledger.com/v1/schedules/sch_a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4 \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"cron": "0 6,18 * * *", "name": "Homepage twice daily"}'
```

The response is the updated schedule.

To pause, send `{"paused": true}`. A paused schedule makes no captures and has no next run. If a run is going, its captures in progress finish and the pages that haven't been started are left out. To resume, send `{"paused": false}`: the next run is the next time the cron matches from now, so runs missed while paused are not made up. A new `cron` also sets the next run from now.

If you change the `url`, change detection starts over: the first capture of the new URL has no previous capture to compare with.

In the [dashboard](https://api.webresourceledger.com/ui#/schedules), each schedule has **Pause**/**Resume** and **Edit** buttons, and **Captures** shows only the captures that schedule made. AI agents can use the MCP tool `update_schedule`, and `list_captures` with `schedule_id`.

---

## Delete a schedule

```bash
curl -X DELETE https://api.webresourceledger.com/v1/schedules/sch_a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4 \
  -H "Authorization: Bearer YOUR_API_KEY"
```

```json
{
  "id": "sch_a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4",
  "deleted": true
}
```

Deletion is permanent. Captures in progress finish, and pages of the current run that haven't been started are left out. The captures the schedule made stay.

---

## Cron expression format

Schedules use standard 5-field cron syntax:

```
+------------ minute (0-59)
|   +-------- hour (0-23)
|   |   +---- day of month (1-31)
|   |   |   + month (1-12)
|   |   |   | +- day of week (0-7, where 0 and 7 are Sunday)
|   |   |   | |
*   *   *   * *
```

**Minimum interval: 1 hour.** Expressions that would fire more than once per hour are rejected with `400`.

Common patterns:

| Expression | Meaning |
|---|---|
| `0 * * * *` | Every hour (at :00) |
| `0 0 * * *` | Every day at midnight UTC |
| `0 9 * * 1` | Every Monday at 9:00 AM UTC |
| `0 0 1 * *` | First day of every month at midnight UTC |
| `0 0 * * 0` | Every Sunday at midnight UTC |
| `0 6,18 * * *` | Twice daily, at 6:00 AM and 6:00 PM UTC |

All times are UTC. There is no DST adjustment.

---

## Schedule limits

Each tenant can have 10 schedules, and paused schedules count toward the limit. A schedule can capture up to 100 URLs. If you reach it, `POST /v1/schedules` returns `429` with `limitType: "schedules"` in the response body, and the MCP `create_schedule` tool returns the same message as a tool error. Delete a schedule to free up a slot; waiting doesn't help. If you need more schedules, email [hello@webresourceledger.com](mailto:hello@webresourceledger.com).

---

## When a run is still going

A run can take longer than the time until the next one. The next run starts only when all pages of the run before have been started. If some still wait, that start is skipped, `lastRun.skippedStarts` counts it, and WRL tries again at the next time the cron expression matches. Skipped starts are not made up for. Pages that are already being captured don't hold up the next run.

WRL starts at most 10 captures a minute for an account, and at most 10 a minute on one host over all accounts, so that a run doesn't put load on a site.

---

## Quota impact

Each run makes one capture per URL. Scheduled captures count against your monthly quota like the captures you start yourself. If the quota left doesn't cover every URL, WRL captures the first ones in the order of your list and leaves out the rest; captures that are still in progress count as used. If nothing is left, the run is skipped and `lastCaptureStatus` becomes `skipped`. On the free tier, WRL emails you once that month that the limit was reached. The schedule stays active and runs again in the new month. Pause a schedule if you don't want it to use quota for a while.

For current quota status, see [GET /v1/account/usage](/api-reference/) or the [Limits & Quotas](/limits/) guide.
