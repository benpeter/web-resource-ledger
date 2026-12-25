---
layout: layouts/doc.njk
title: Scheduled Captures
description: Automate recurring captures with cron-style schedules. WRL runs each schedule at its configured interval and submits a new capture automatically.
---

# Scheduled Captures

Scheduled captures repeat captures of a URL, of a list of URLs, or of a website that WRL crawls. Give a cron expression and WRL starts a run each time it matches.

Each capture of a run counts against your monthly quota. The capture artifacts, verification, and audit trail work exactly the same as manually submitted captures.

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
  "urlCount": 1,
  "crawl": null,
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

`urls` lists every URL the schedule captures; for a schedule of one page it holds that one URL. The response also has `estimate`, with the captures and the cost of the next 30 days (see [What a schedule costs](#what-a-schedule-costs)).

In the [dashboard](https://api.webresourceledger.com/ui#/schedules), the **Create new schedule** form does the same and shows the cost before you save. A capture's page links to that form with the capture's URL filled in (**watch this page**), and when a capture finishes in an account that has no schedules yet, the captures list offers the same link once.

---

## Watch several URLs

A schedule can capture a list of pages on every run, for example the terms, privacy and pricing pages of a site. Send `urls` instead of `url`, with 1 to 10,000 URLs:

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

Each run makes one capture per URL, and all of them carry the schedule's ID, so `GET /v1/captures?schedule_id=...` lists them. WRL starts up to 10 captures a minute for an account, so the last page of a list of 25 URLs starts after about three minutes. Each capture then takes 20 to 60 seconds. A run takes longer when several URLs are on a host that other accounts capture too, or when many schedules and crawls run: WRL captures at most 20 of their pages at a time, over all accounts. Change detection compares each capture with the earlier captures of the same URL. In the schedule record, `url` is the first URL of the list and `lastCaptureId` the capture of the last one.

Every URL is checked like `url`, and a URL listed twice is refused. Each URL counts against your monthly quota on every run: three URLs captured daily use about 90 captures a month. In the dashboard, put one URL per line in the field **Pages, one address per line**.

The request body can have up to 1 MB. A longer list answers `413`; split it into two schedules.

---

## Crawl a website

With `crawl`, each run [crawls](/crawls/) a website. It starts at `url`, follows the links, and captures every page again:

```bash
curl -X POST https://api.webresourceledger.com/v1/schedules \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://old.example.edu/",
    "name": "old.example.edu weekly",
    "cron": "0 0 * * 1",
    "crawl": { "maxPages": 500 }
  }'
```

`crawl` can have `scope` (`host` or `subdomains`), `maxPages`, `pathPrefix`, `maxDepth`, `sitemap` and `robots`. They mean the same as [for a single crawl](/crawls/#what-a-crawl-captures), and `{}` takes the defaults, with at most 100 pages. To start at several addresses, send `urls` with up to 100 of them.

In the dashboard, choose **A website, by following its links** in the form. If you have crawled the site before, **Put on a schedule** on the page of that crawl fills in the form with its settings.

Each run is a crawl with its own page in the dashboard and its own [signed list](/crawls/#the-signed-list), and it sends the webhook event [`crawl.complete`](/webhooks/#crawl-complete). **Runs** in the list of schedules leads to them. With the API, use `GET /v1/crawls?schedule_id=...`.

### What changed since the run before

About a minute after a run ends, WRL compares it with the run before:

| Result | Meaning |
|---|---|
| New | The run before didn't find the page |
| Changed | The text of the page differs |
| Gone | The page answered in the run before. Now it answers HTTP 404 or 410, or no link and no sitemap leads to it any more |

The page of the run in the dashboard shows the numbers and has a filter for each. With the API, they are in `compared` of the crawl and in `lastRun.compared` of the schedule:

```json
{
  "previousCrawlId": "crl_b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7",
  "previousStartedAt": "2026-12-21T00:00:04.000Z",
  "newPages": 2,
  "changedPages": 3,
  "gonePages": 1
}
```

To list the pages, add the filter `change` with `new`, `changed` or `gone`:

```bash
curl "https://api.webresourceledger.com/v1/crawls/crl_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/pages?change=gone" \
  -H "Authorization: Bearer YOUR_API_KEY"
```

A run is compared with the last one that had the same start addresses and crawl settings and captured at least one page. So the first run after you change a setting has nothing to compare with, and `compared` is `null`.

When a link is missing, WRL calls the page behind it gone only if both runs captured the whole website and it could read the page that had the link. After a run that reached its page limit or ran out of captures, WRL can't tell. A page that answers with an error the first time WRL captures it is not counted as new.

You can get these numbers and the pages [by email](/change-notifications/#new-and-gone-pages-of-a-website).

---

## What a schedule costs

A capture costs the same whether you start it or a schedule does: 200 a month are free, then the price depends on the volume (see [pricing](https://webresourceledger.com/#pricing)). These are the numbers for an account with a payment method and no other schedules:

| Schedule | Captures in 30 days | Cost |
|---|---|---|
| 1 page, daily | 30 | €0.00 |
| 1 page, every hour | 720 | €26.00 |
| 100 pages, daily | 3,000 | €140.00 |
| 1 page, every 5 minutes | 8,640 | €422.00 |
| 1 page, every minute | 43,200 | €1,652.00 |
| A crawl of up to 500 pages, every Monday | at most 2,500 | at most €115.00 |

Nobody knows before a run how many pages a crawl will find, so the estimate counts `maxPages` for each run and `atMost` is `true`. You pay for the pages it captures.

An account without a payment method is never charged. Its schedules stop capturing when the 200 free captures are used up and go on in the next month. One page every minute uses them in 3 hours and 20 minutes.

The dashboard shows the captures and the cost while you fill in the form. With a payment method, the button names the amount, for example **Create schedule, about €140.00 a month**. To ask from a script before you create a schedule, send the same body to `POST /v1/schedules/estimate`. It saves nothing. You can send `urlCount` instead of the URLs:

```bash
curl -X POST https://api.webresourceledger.com/v1/schedules/estimate \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"urlCount": 100, "cron": "0 6 * * *"}'
```

```json
{
  "days": 30,
  "runs": 30,
  "capturesPerRun": 100,
  "captures": 3000,
  "atMost": false,
  "minutesPerRun": 10,
  "cost": { "currency": "EUR", "amount": 140, "qualifiedTimestamps": 0 },
  "allSchedules": { "captures": 3000, "amount": 140, "atMost": false },
  "free": { "perMonth": 200, "leftThisMonth": 200 },
  "hasPaymentMethod": true,
  "monthlyLimit": null,
  "freeCapturesLastUntil": null,
  "nextRuns": ["2026-04-01T06:00:00.000Z", "2026-04-02T06:00:00.000Z", "2026-04-03T06:00:00.000Z"],
  "notes": []
}
```

`cost.amount` is what this schedule adds to the price of your active schedules, and `allSchedules` is the price of all of them together. Captures you start yourself are not included. `freeCapturesLastUntil` is the time of the run that uses the last free capture, for an account without a payment method. To see what a change would cost, send `scheduleId` with the fields you want to change.

If you have set a [monthly limit](/limits/#monthly-limit), WRL doesn't save a schedule with which your schedules together would cost more. The answer is `409` and names the amount.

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

## Get an email when a page changes

Each capture of a schedule is compared with the page as it was before. To get an email about the changes, choose **Once a week**, **Once a day** or **As it happens** under **Email me when a page changes**, in the form for a new schedule or under **Edit**. With the API, send `changeNotifications` when you create or change the schedule:

```bash
curl -X PATCH https://api.webresourceledger.com/v1/schedules/sch_a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4 \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"changeNotifications": {"email": "daily", "minWords": 5}}'
```

With `weekly` the email comes every Monday, also when nothing changed. [Change Notifications](/change-notifications/) describes the fields and what counts as a change. `null` removes the setting. A setting for a single page goes before that of the schedule. The webhook event [`capture.changed`](/webhooks/#capture-changed) tells your own code about the same changes.

---

## Collect the changes in a case

A schedule can fill a [case](/cases/). Choose it under **Put the captures into a case** in the form, or click **Watch these pages** on the page of the case. With the API, send `caseId` when you create or change the schedule:

```bash
curl -X PATCH https://api.webresourceledger.com/v1/schedules/sch_a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4 \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"caseId": "case_0f1e2d3c4b5a69788796a5b4c3d2e1f0"}'
```

The case gets the first capture that shows the page, and after that each one whose text differs from the newest capture of the page in the case. WRL compares them as on [Sites](/sites/#how-wrl-decides-the-text-changed): only with captures in a window of the same size, and without the rules for change emails. A failed capture is not added. Neither is one on which the site refused WRL (HTTP 401, 403, 429 or 503) or showed only a login form. It stays in your account, and you can add it to the case yourself.

A case holds 500 captures and file records. A full one gets no more, and the schedule goes on without it. A schedule can't be saved with a case that is full already. `null` takes the schedule off the case, and what is in the case stays there.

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
      "urlCount": 1,
      "crawl": null,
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
        "endReason": "all_pages_done",
        "startedAt": "2026-03-31T00:00:00.000Z",
        "finishedAt": "2026-03-31T00:01:00.000Z",
        "counts": { "found": 1, "queued": 0, "capturing": 0, "captured": 1, "failed": 0, "leftOut": 0 },
        "changed": 1,
        "compared": null,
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
  "limit": null
}
```

`limit` is `null`: there is no limit to how many schedules an account can have. `urls` has the first 100 URLs of each schedule and `urlCount` the number of all; `GET /v1/schedules/{id}` returns the whole list. `lastCaptureId` and `lastCaptureStatus` reflect the most recent run (for a watch list, its last URL; for a crawl, the page started last). `lastCaptureStatus` is `pending` while that capture runs, then `complete` or `failed`. It is `skipped` when the run was skipped because the monthly quota was used up, and `blocked` when every URL was flagged as unsafe. Use `lastCaptureId` to retrieve the full capture record or verify the artifact. `changeSummary` says what changed in that capture compared with the previous capture of the same URL: whether the page's text changed, lines added and removed in the HTML, whether the screenshot differs, and how many response headers changed. The dashboard's Changed and Unchanged badges follow the text. It is `null` until there are two captures to compare, and only the list fills it in.

`lastRun` is the newest run with all its pages: how many wait to be started (`queued`), are being captured, are done, failed or were left out, and how many have another text than in the capture before (`changed`). Its `status` is `running`, then `complete`. It is `stopped` when pages were left out because the quota was used up, and `cancelled` when you paused the schedule before all pages were started. `endReason` says why a run ended: `all_pages_done`, `quota`, `cancelled`, `account` (the account can't capture) or `time_limit` (after 7 days). A run that crawls can also end with `page_limit` or `site_refused` (the site refused five pages in a row). WRL keeps the numbers of a list for 30 days after a run. Crawls and all captures stay.

To see only captures triggered by a specific schedule, add the `schedule_id` filter when listing captures:

```bash
curl "https://api.webresourceledger.com/v1/captures?schedule_id=sch_a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4" \
  -H "Authorization: Bearer YOUR_API_KEY"
```

---

## Edit, pause or resume a schedule

Send only the fields you want to change. `url`, `urls` and `cron` go through the same checks as when you create a schedule. `urls` replaces the whole list; `url` turns a watch list back into a schedule of one page. `crawl` replaces all settings of the crawl, and `"crawl": null` captures just the URLs again, without following links.

```bash
curl -X PATCH https://api.webresourceledger.com/v1/schedules/sch_a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4 \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"cron": "0 6,18 * * *", "name": "Homepage twice daily"}'
```

The response is the updated schedule, with the `estimate` for the next 30 days.

To pause, send `{"paused": true}`. A paused schedule makes no captures and has no next run. If a run is going, its captures in progress finish and the pages that haven't been started are left out. A crawl then has the status `cancelled`. To resume, send `{"paused": false}`: the next run is the next time the cron matches from now, so runs missed while paused are not made up. A new `cron` also sets the next run from now.

If you change the `url`, change detection starts over: the first capture of the new URL has no previous capture to compare with.

In the [dashboard](https://api.webresourceledger.com/ui#/schedules), each schedule has **Pause**/**Resume** and **Edit** buttons, and **Captures** shows only the captures that schedule made. A schedule that crawls has **Runs** there, with its crawls. AI agents can use the MCP tool `update_schedule`, and `list_captures` with `schedule_id`.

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

**Shortest interval: 1 minute.** A cron expression with five fields can't describe a shorter one. How often a long list can run depends on its length: WRL starts up to 10 pages a minute per account, so a run of 100 pages takes 10 minutes or more. If pages of a run are still waiting when the next run is due, that run is skipped.

| URLs in the list | Time for one run | Shortest interval that works |
|---|---|---|
| 1 to 10 | 1 minute | Every minute |
| 50 | 5 minutes | Every 5 minutes |
| 100 | 10 minutes | Every 10 minutes |
| 1,000 | 1 hour 40 minutes | Every 2 hours |
| 10,000 | 16 hours 40 minutes | Daily |

Common patterns:

| Expression | Meaning |
|---|---|
| `* * * * *` | Every minute |
| `*/15 * * * *` | Every 15 minutes |
| `0 * * * *` | Every hour (at :00) |
| `0 0 * * *` | Every day at midnight UTC |
| `0 9 * * 1` | Every Monday at 9:00 AM UTC |
| `0 0 1 * *` | First day of every month at midnight UTC |
| `0 0 * * 0` | Every Sunday at midnight UTC |
| `0 6,18 * * *` | Twice daily, at 6:00 AM and 6:00 PM UTC |

All times are UTC. There is no DST adjustment.

---

## Limits

A schedule can have up to 10,000 URLs, or crawl up to 10,000 pages from up to 100 start addresses. There is no limit to the number of schedules. What limits them is your monthly quota.

---

## When a run is still going

A run can take longer than the time until the next one. The next run starts only when all pages of the run before have been started. If some still wait, that start is skipped, `lastRun.skippedStarts` counts it, and WRL tries again at the next time the cron expression matches. Skipped starts are not made up for. Pages that are already being captured don't hold up the next run.

A crawl can find new pages until its last capture is done. So the next run of a schedule that crawls starts only when the run before has ended.

WRL starts at most 10 captures a minute for an account, and at most 10 a minute on one host over all accounts, so that a run doesn't put load on a site.

---

## Quota impact

Each run makes one capture per URL. Scheduled captures count against your monthly quota like the captures you start yourself. If the quota left doesn't cover every URL, WRL captures the first ones in the order of your list and leaves out the rest; captures that are still in progress count as used. If nothing is left, the run is skipped and `lastCaptureStatus` becomes `skipped`. On the free tier, WRL emails you once that month that the limit was reached. The schedule stays active and runs again in the new month. A crawl you start yourself waits for new captures. One on a schedule ends with the pages it has. Pause a schedule if you don't want it to use quota for a while.

For current quota status, see [GET /v1/account/usage](/api-reference/) or the [Limits & Quotas](/limits/) guide.
