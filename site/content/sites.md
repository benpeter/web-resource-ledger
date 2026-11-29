---
layout: layouts/doc.njk
title: Sites and Page History
description: See the captures you have of one website grouped by page, with how many versions each page has and the state of its latest capture.
---

# Sites and Page History

A site is the captures your account has of one host, such as `example.com`. You don't create it: every capture belongs to the site of its URL, whether you made it by hand, in a batch, by a schedule or through MCP. `http` and `https` captures of a host are the same site; `www.example.com` and `example.com` are two sites.

The site view groups those captures by page (one URL) and answers three questions per page: how often it was captured, how often its text changed, and whether its latest capture is in order.

## Pages, captures and versions

For each page WRL counts:

- **Captures**: the complete captures of the URL.
- **Versions**: how many different texts those captures show in a row. A page captured five times whose text changed once has two versions. If the text goes back to an earlier wording, that counts as a new version too.
- **Last change**: when the current version was first seen. For a page whose text never changed, that is its first capture.

### How WRL decides the text changed

Each capture is compared with the previous complete capture of the same URL in your account. WRL takes the rendered HTML from the capture, then:

1. removes comments and the `script`, `style`, `noscript` and `template` elements with their content,
2. replaces every remaining tag with a space,
3. decodes `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, `&nbsp;` and numeric references such as `&#8364;`,
4. collapses every run of whitespace into one space and trims both ends,
5. hashes the result as UTF-8 with SHA-256.

The text changed when the two hashes differ. For a file capture, such as a PDF, WRL hashes the file itself. The HTML is in the signed bundle of each capture, so you can recompute the hash yourself.

This ignores a new tracking script, a reordered attribute or a response header that differs on every request, which the HTML and header comparisons in [change detection](/webhooks/#change-detection-conditional) report as changes. It doesn't ignore text that changes on every load, such as a clock or a rotating quote: such a page gets a new version with each capture. [Compare](/verification/) two captures to see what differs.

## Page states

The state comes from the latest capture of the page, of any status:

| State | Meaning |
|---|---|
| `on_record` | The latest capture is complete and in order |
| `capturing` | A capture is still pending |
| `failed` | The latest capture failed. [Why captures fail](/limits/#why-captures-fail) lists the reasons |
| `error_status` | The site answered the latest capture with HTTP 400 or above, for example a 404 page |
| `partial` | The latest capture is a partial render |
| `quarantined` | The URL was flagged as unsafe |

`failed`, `error_status` and `partial` together are the pages that need attention.

## Through the API

List your sites, most pages first:

```bash
curl https://api.webresourceledger.com/v1/sites \
  -H "Authorization: Bearer $WRL_API_KEY"
```

```json
{
  "data": [
    { "host": "example.com", "pages": 298, "captures": 1204, "lastCaptureAt": "2026-11-29T06:00:41.000Z" }
  ]
}
```

`GET /v1/sites/example.com` gives the totals of one site and the number of pages per state. List the pages of a site in URL order:

```bash
curl "https://api.webresourceledger.com/v1/sites/example.com/pages?state=attention" \
  -H "Authorization: Bearer $WRL_API_KEY"
```

```json
{
  "host": "example.com",
  "data": [
    {
      "url": "https://example.com/pricing",
      "path": "/pricing",
      "state": "on_record",
      "captures": 14,
      "versions": 4,
      "firstCaptureAt": "2026-06-02T08:14:11.000Z",
      "lastCaptureAt": "2026-11-29T06:00:41.000Z",
      "lastChangeAt": "2026-11-27T15:02:10.000Z",
      "last": {
        "id": "cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
        "status": "complete",
        "httpStatus": 200,
        "renderQuality": "full",
        "verifyUrl": "https://api.webresourceledger.com/v1/verify/cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6"
      }
    }
  ],
  "next": null
}
```

| Parameter | Description |
|---|---|
| `state` | A page state, `attention`, or `changed` (pages whose text changed at least once) |
| `prefix` | Only pages whose path starts with this, such as `/blog/` |
| `limit` | Pages per answer, 1 to 5,000, default 1,000 |
| `after` | Pass `next` from the previous answer to get the following pages |

`GET /v1/captures?host=example.com` lists the captures of one site, newest first. The [API reference](/api-reference/) has every field.

## Page history

The history of one page lists its versions, newest first: when each was first and last seen, its captures with how they were started (on publish, by a site check, by a schedule or by request) and their verification pages, and a comparison with the version before. Captures that did not complete are listed apart and belong to no version. First and last seen are capture times: WRL knows nothing about the page between two captures.

In the dashboard, a page in the site tree opens its history. "What did this page say on" takes a day and names the last capture by the end of that day (UTC), the first one after it, and whether both show the same text. "Download history (CSV)" gives one row per capture with its version, text hash and verification link.

```bash
curl "https://api.webresourceledger.com/v1/sites/example.com/history?url=https%3A%2F%2Fexample.com%2Fpricing&at=2026-10-05" \
  -H "Authorization: Bearer $WRL_API_KEY"
```

```json
{
  "url": "https://example.com/pricing",
  "host": "example.com",
  "captures": 14,
  "versions": [
    {
      "number": 4,
      "textHash": "sha256:9f2c...",
      "firstSeenAt": "2026-11-27T15:02:10.000Z",
      "lastSeenAt": "2026-11-29T06:00:41.000Z",
      "changeFromPrevious": { "baseId": "cap_...", "targetId": "cap_...", "diffUrl": "https://api.webresourceledger.com/v1/captures/cap_.../diff/cap_..." },
      "captures": [
        { "id": "cap_...", "createdAt": "2026-11-29T06:00:41.000Z", "source": "check", "renderQuality": "full", "httpStatus": 200, "verifyUrl": "https://api.webresourceledger.com/v1/verify/cap_..." }
      ]
    }
  ],
  "attempts": [],
  "truncated": false,
  "at": {
    "requested": "2026-10-05T23:59:59.999Z",
    "before": { "id": "cap_...", "createdAt": "2026-10-01T06:00:12.000Z", "version": 3 },
    "after": { "id": "cap_...", "createdAt": "2026-10-08T06:00:09.000Z", "version": 3 },
    "sameText": true
  }
}
```

`at` takes a date (the end of that day in UTC) or an ISO 8601 time. The history covers the latest 5,000 captures of a page.

## Keep a site current

A site's record only grows when its pages are captured again. [Capture on Publish](/capture-on-publish/) sets up a publish hook for your deploy platform or CMS and a daily check of your sitemap.

## Through MCP

`list_sites`, `list_site_pages` and `get_page_history` answer the same questions for an AI agent, and `check_site` captures pages of a site; see [MCP](/mcp/#sites).

## Related

- [Batch captures](/batch/) to capture all pages of a sitemap once
- [Schedules](/schedules/) to capture pages again on a timetable
- [Webhooks](/webhooks/) to hear about each capture and whether its text changed
