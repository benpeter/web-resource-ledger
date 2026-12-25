---
layout: layouts/doc.njk
title: Limits & Quotas
description: How WRL enforces rate limits (burst protection) and monthly quotas (usage caps), with response examples and operator override instructions.
---

# Limits & Quotas

WRL enforces two types of request limits: **rate limits** (short-term burst protection) and **quotas** (monthly usage caps). Both return `429` responses, but they are distinct and require different handling.

## Rate Limits vs Quotas

| | Rate Limits | Quotas |
|---|---|---|
| **Scope** | Per IP or per tenant | Per tenant |
| **Window** | 60 seconds | Calendar month |
| **Reset** | Within 60 seconds (`Retry-After` gives the seconds) | First of next month |
| **429 `limitType`** | `'tenant'` or absent | `'quota'` |
| **`Retry-After` format** | Seconds (integer) | HTTP-date |

---

## Monthly Quotas

Each tenant is assigned a tier that determines their monthly limits.

| Tier | Captures / month | Storage / month |
|---|---|---|
| Free (no payment method) | 200 | 10 GB |
| Pay per capture (payment method on file) | No limit, or [the amount you set](#monthly-limit) | No limit |

Both count what is new in a month. When the next month starts they begin at 0 again. That deletes nothing: the captures of the months before are still there. When the bill comes, and what happens when a payment fails, is on the page [Billing](/billing/).

### Checking Usage

The answer to every accepted capture, batch and file record has `X-Quota-*` headers, so you can follow your usage without another request.

| Header | Description |
|---|---|
| `X-Quota-Used` | Captures done so far this month. Those in progress are not in it yet. |
| `X-Quota-Limit` | Captures allowed this month. Only for accounts with a limit. |
| `X-Quota-Remaining` | Captures left this month. Only for accounts with a limit. |

To check usage without submitting a capture, call the account usage endpoint with an API key that has the `read` scope (a `capture` key includes it). The MCP tool `get_usage` returns the same numbers.

```bash
curl https://api.webresourceledger.com/v1/account/usage \
  -H "Authorization: Bearer YOUR_API_KEY"
```

The response has `captures` and `storageBytes`, each with `used`, `limit` and `remaining` (`limit` and `remaining` are null when there is no limit), the billing status and `resetsAt`.

### Quota Exceeded Response

When a capture request would exceed the monthly quota, WRL returns a `429` before any capture work is attempted.

```bash
curl -X POST https://api.webresourceledger.com/v1/captures \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com"}'
```

```
HTTP/1.1 429 Too Many Requests
Retry-After: Mon, 01 Apr 2026 00:00:00 GMT
Content-Type: application/json
```

```json
{
  "type": "about:blank",
  "status": 429,
  "title": "Too Many Requests",
  "detail": "Free tier limit reached (200/200). Add a payment method to continue capturing. Resets 2026-04-01T00:00:00.000Z.",
  "limitType": "quota",
  "quota": {
    "limit": 200,
    "used": 200,
    "resource": "captures",
    "resetsAt": "2026-04-01T00:00:00.000Z"
  }
}
```

Key differences from rate-limit `429` responses:

- `limitType` is `'quota'`, not `'tenant'` or absent
- `quota.resource` indicates which limit was hit: `'captures'`, `'storage'` or `'cost'` (your [monthly limit](#monthly-limit))
- `Retry-After` is an HTTP-date string (not a seconds integer); it points to the first second of the next billing period

### Monthly Limit

With a payment method the [bill](/billing/) grows with every capture. To cap it, set an amount in euros under **Monthly Limit** on the [Billing page](https://api.webresourceledger.com/ui?from=docs#/billing) of the dashboard. An empty field means no limit, and nobody gets one without asking. The amount counts the captures and the qualified timestamps of a calendar month (UTC). €0 keeps the 200 free captures.

When the next capture would cost more than the amount, WRL stops as it does when the free captures are used up:

- A capture, a batch or a file record answers `429` with `limitType: "quota"`. `quota.resource` is `"cost"`, and `limit` and `used` are euros. A batch is refused as a whole, and the answer says how many captures still fit.
- A crawl waits. It goes on by itself when you raise the limit or when the next month starts, and it ends after 7 days of waiting.
- The run of a schedule ends or is skipped. The schedule goes on next month.
- A site check or a publish hook call lists the pages it couldn't capture under `leftOut`.

You get an email at 80% of the amount and one when the first capture is refused.

`POST` and `PATCH /v1/schedules` answer `409` with `limitType: "monthly_limit"` when all your schedules together would cost more than the amount in 30 days. `detail` names the cost, and `estimate` has the numbers. A change that costs no more than before is always saved.

In a signed-in session you can also set the amount with `PATCH /v1/account/settings` and `{"monthlyLimit": 20}`, or remove it with `null`. An API key can read it, in `billing.monthlyLimit` of `GET /v1/account/usage`, but not change it. So a script can't raise its own limit.

How exact it is: captures in progress count as if they were done, so requests sent one after another don't go past the amount. Requests that arrive at the same moment can each find the same room. The month can then cost more, by the price of the captures that were in progress at that moment. Crawls and schedules check the room again before each page. When an account has captures with and without qualified timestamps in progress, WRL can't tell them apart and counts them like the new one, a difference of €0.10 for each.

### Batch Captures and Quotas

Batch requests check quota upfront for the entire batch before any capture is queued. If the batch would exceed the remaining quota, the **entire batch is rejected** with a single `429` response, and no items are accepted.

For example, if you have 5 captures remaining and submit a batch of 8 URLs, all 8 are rejected. Resubmit a smaller batch that fits within the remaining quota, or wait until the quota resets.

See [Batch Captures](/batch/) for full batch error handling patterns.

### File Records and Quotas

A [file record](/chat-exports/) (`POST /v1/records`) counts as one capture, whatever the number of files in it, and it uses no storage. A record can have up to 20 files, 500 MB together. WRL gets their hashes, not the files. If the timestamp service doesn't answer, the request returns `503` and nothing is counted.

### MCP Captures and Quotas

The MCP tools `capture_url`, `batch_capture` and `create_file_record` check the same quota, and `batch_capture` checks it for the whole batch. Instead of a `429` they answer with a tool error whose text is the `detail` above, for example "Free tier limit reached (200/200). Add a payment method to continue capturing. Resets 2026-04-01T00:00:00.000Z."

### Accounts That Can't Capture

An account that is blocked for non-payment, or that has a pending deletion, can't capture at all. Capture requests answer `403` instead of `429`, and the MCP capture tools return the same text as a tool error:

- "This account is blocked because a bill isn't paid. Pay it on the Billing page of the dashboard."
- "This account is scheduled for deletion on 2026-12-14 and can't capture. To keep the account, sign in to the dashboard before that day."

Retrying doesn't help. A blocked account captures again once the bill is paid. An account that is scheduled for deletion you can [keep](/security/data-retention/#keep-the-account-after-all).

---

## Schedules

| Limit | Value |
|---|---|
| [Schedules](/schedules/) per account | No limit |
| Shortest interval | 1 minute |
| URLs per schedule | 10,000 |
| Pages per run when a schedule [crawls a website](/schedules/#crawl-a-website) | 100 unless you set `maxPages`, at most 10,000 |
| Start addresses of that crawl | 100 |
| Request body with a list of URLs | 1 MB (256 KB in MCP) |
| Captures a run starts | 10 a minute for an account, over all its schedules |
| Captures started on one host | 10 a minute, over all accounts |
| Pages of schedules and crawls captured at the same time | 20, over all accounts. The account with the fewest in progress is next, then the one that has [waited longest](/crawls/#while-it-runs) |
| Longest run | 7 days, then the remaining pages are left out |

Each scheduled run uses one capture per URL from the monthly quota. If the quota doesn't cover the whole list, the first URLs are captured and the rest are left out. A run that crawls a website uses one capture per page it finds, up to `maxPages`. [What a schedule costs](/schedules/#what-a-schedule-costs) has examples.

An operator can limit the number of schedules of one account. If yours has a limit, `GET /v1/schedules` returns it as `limit`, which is `null` otherwise. Creating one schedule too many answers `429` with `limitType: "schedules"`, and the MCP `create_schedule` tool returns the same text as a tool error:

- "Schedule limit reached (5). Delete an existing schedule to create a new one."

Paused schedules count. There is no `Retry-After` header because waiting doesn't help; deleting a schedule does.

---

## Crawls

A [crawl](/crawls/) captures a website by following its links, or a list of pages.

| Limit | Value |
|---|---|
| Pages per crawl | 100 unless you set `maxPages`, at most 10,000 |
| Start addresses | 100 |
| Pages in a list (`"scope": "list"`) | 10,000 |
| Request body | 1 MB |
| Crawls at the same time | No limit. They share the pace of the account |
| Pages started | 10 a minute for an account, together with its schedules |
| Pages started on one host | 10 a minute, over all accounts. Fewer when robots.txt has a `Crawl-delay`, or when the site answers 429 or 503. No limit on hosts you have [verified](/site-ownership/) |
| Links read on one page | 5,000 |
| Query strings on one path | 50 |
| Hosts in one crawl | 1,000 |
| Sitemap | 5,000 URLs from up to 50 files, each at most 5 MB |
| Longest crawl | 7 days, or 14 days when it had to wait for captures |
| Crawls on a [schedule](/schedules/#crawl-a-website) | No limit. The next run starts when the one before has ended |

Each captured page uses one capture from the monthly quota. If no captures are left when you start a crawl, the answer is `429` with `limitType: "quota"`. If they run out later, the crawl gets the status `waiting` and goes on when there are captures again: at the start of the next month, or after you add a payment method or raise your [monthly limit](#monthly-limit). After 7 days of waiting it ends, and the pages that were not captured are listed with the reason `quota`. The run of a schedule doesn't wait. It ends when the captures run out.

If a host refuses five pages in a row (HTTP 401, 403, 429 or 503, a bot check, or no answer), the crawl captures nothing more there.

---

## Case Limits

A case is a named group of your captures, and of [files you recorded yourself](/cases/#add-your-own-files), with a note for each. Cases are free and don't count toward any quota.

| What | Limit |
|---|---|
| Cases per account | 200 |
| Captures and file records per case | 500 together |
| Case name | 120 characters, one line |
| Case description, and the note of a capture or file record | 2,000 characters each |
| Body of a request to `/v1/cases` | 64 KB |
| Reports | 10 a minute per account |
| ZIP file with bundles | 500 MB. A larger case is split, and `GET /v1/cases/{caseId}` lists the files under `export` |

One case or capture too many answers `409`. For a case, `limitType` is `"cases"`:

- "Your account can keep 200 cases. Delete one with DELETE /v1/cases/{caseId}, then try again."

For captures and file records it is `"case_captures"`, and nothing in the call is added:

- "A case can hold 500 captures and file records. This one has 490, and you asked to add 34. Nothing was added."

`POST /v1/captures`, `POST /v1/captures/batch` and `POST /v1/records` with a `caseId` check this before they capture or sign anything, and the MCP tools return the same text as a tool error.

`POST /v1/crawls` with a `caseId` answers `409` too when the case has less room than the crawl can have pages:

- "A case can hold 500 captures and file records. This one has 490, so a crawl into it can have 10 pages at most. This crawl can have 100."

A schedule can't be saved with a full case. When its case fills up later, the schedule goes on and the case gets no more.

Reports have a limit of their own, so they never use up your captures. The eleventh in a minute answers `429` with a `Retry-After` header.

---

## Change Notifications

| What | Limit |
|---|---|
| Schedules, sites and pages with [change notifications](/change-notifications/) per account | 5,000 |
| Emails about changes | One a week for everything set to "once a week", one a day for everything set to "once a day". One an hour for each schedule, site or page set to "as it happens". |
| Pages listed in one email | 20, with a link to the rest |
| CSS selectors in one setting | 10, each up to 200 characters |
| Text of a page that is compared word by word | 500 KB. A longer page is reported without the words. |

---

## Site Limits

These apply to [sites](/sites/) that WRL keeps current through the [publish hook](/capture-on-publish/) and sitemap checks.

| What | Limit |
|---|---|
| Sites with settings per account | 10, or 100 with a payment method |
| Pages named in one hook call or `POST /v1/sites/{host}/check` call | 100 |
| Body of such a call | 256 KB |
| Hook calls per site | 60 an hour, then `429` with `Retry-After` |
| Checks per site | One every 5 minutes |
| Captures one check starts | `maxCapturesPerCheck`, 1 to 1,000 (100 by default), or `maxCaptures` in the call that asks for the check |
| What a check reads | Up to 5,000 URLs from up to 50 child sitemaps, each file at most 5 MB |
| Hosts with [ownership verification](/site-ownership/) per account | 10 |
| Ownership checks you start | 10 an hour per host |

A hook call or `POST /v1/sites/{host}/check` doesn't answer `429` when the monthly quota is used up, or `403` when the account can't capture. WRL captures the pages the quota covers and lists the rest under `leftOut`, each with a reason. A call that names pages has the list in its answer, and a check stores it in `settings.lastCheck`. Captures that a site starts don't count toward the per-minute capture limit below. WRL spreads them out at that rate.

---

## Rate Limits

Rate limits protect against short bursts of traffic. They apply independently of quotas: you can hit a rate limit even when quota is plentiful, and you can exhaust quota without ever hitting a rate limit.

### Per-IP Limits

Unauthenticated or low-trust requests are subject to per-IP rate limiting. The limit applies to the originating IP address.

| What | Limit per IP address |
|---|---|
| Verification and signing keys (`/v1/verify/{id}`, `/.well-known/signing-key`, `/.well-known/signing-keys`), shared cases (`/v1/shared-cases/{token}`), capture records, status, artifact and certificate downloads without an API key (`/v1/captures/{id}`, `/status`, `/artifacts/...`, `/certificate`), and MCP tool listing without a key | 60 a minute, shared |
| `GET /v1/account/usage` with an API key, sign-in, and changes to the account in the dashboard | 10 a minute, shared |

### Per-Session Limits

A signed-in browser can read its own session, usage and settings 60 times a minute. This doesn't count toward the limits of the IP address, so several people in one office don't block each other.

### Per-Tenant Limits

Authenticated requests are rate-limited per tenant. The count starts again at the start of each minute; `Retry-After` and `X-RateLimit-Reset` say how many seconds away that is.

| What | Default per tenant |
|---|---|
| Captures (each URL in a batch counts), file records and started crawls (each counts once) | 10 a minute |
| Lists of captures (`GET /v1/captures`) | 30 a minute |
| Sitemap reads (`POST /v1/sitemap` and `POST /v1/sites/{host}/sitemap` together) | 10 a minute |
| Cost estimates of schedules (`POST /v1/schedules/estimate`) | 60 a minute |
| Cost estimates of crawls (`POST /v1/crawls/estimate`) | 10 a minute |

If you need a higher capture limit, email [hello@webresourceledger.com](mailto:hello@webresourceledger.com).

### Rate Limit Response

```
HTTP/1.1 429 Too Many Requests
Retry-After: 42
X-RateLimit-Limit: 10
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 42
Content-Type: application/json
```

```json
{
  "type": "about:blank",
  "status": 429,
  "title": "Too Many Requests",
  "detail": "Per-tenant rate limit exceeded.",
  "limitType": "tenant"
}
```

- `limitType` is `'tenant'` for per-tenant limits, or absent for per-IP limits
- `Retry-After` is the number of seconds until you can send again. That is the start of the next minute, or a later one when a batch has used the next minutes already

When you receive a rate-limit `429`, wait the number of seconds in `Retry-After` before retrying. Each URL of a batch counts. A batch that is larger than what is left of the minute is accepted, and WRL starts its other URLs in the next minutes; see [Batch Captures](/batch/#rate-limits-and-quotas).

---

## Screenshot Size

Pages render in a window 1,280 by 720 CSS pixels. The screenshot covers the top 8,000 CSS pixels of a page, at twice that resolution, so the largest is 2,560 by 16,000 pixels. A screenshot that would be larger than about 24 MB that way, on a page full of photos for example, has one pixel per CSS pixel instead.

Some pages crash the browser when it takes the screenshot, also ordinary ones such as a long encyclopedia article. WRL then loads the page again at once and lets the browser draw it with one pixel per CSS pixel. If that fails too, each screenshot covers 4,000 pixels of the page instead of 8,000, and the five together 20,000. A second or later attempt starts with one of these. `render.screenshotScale` is `1` when the screenshot has one pixel per CSS pixel. It is signed into the WACZ bundle's `captureQuality`, and the verification page, the certification form and MCP `get_capture` say it. The capture is a full one.

A longer page goes on in further screenshots: from 8,000 to 16,000 pixels, from 16,000 to 24,000 and so on. A capture has up to five, which is 40,000 pixels. The further ones have one pixel per CSS pixel. Each begins where the one before ends. WRL scrolls down for them, and what is fixed to the window, such as a menu bar or a popup, is in the first one only. WRL takes no further one once the screenshots of a capture have 64 MB together, or after 30 seconds. A page that gets longer while a visitor scrolls, such as a timeline, is covered down to where it ended at the first screenshot.

`artifacts.moreScreenshots` in the capture record has the address of each further screenshot and the part of the page it shows, for example `{"from": 8000, "to": 16000}`. They are in the WACZ bundle, and `captureQuality` lists the parts, signed. When a further screenshot would show nothing from top to bottom though the page has text there, for example behind a cookie wall, WRL leaves it out and takes no more. The verification page and the dashboard show them below the first. A comparison of two captures compares the first screenshot only. Captures made before 26 December 2026 have no further screenshots.

The rendered HTML in the bundle has the whole page, however long it is.

`POST /v1/captures` takes another window size as `viewport`, for example a phone's `{"width": 390, "height": 844}`: width 320 to 1,920 and height 320 to 1,440 CSS pixels. Up to 1,280 wide each screenshot covers 8,000 pixels of the page; in a wider window it covers less, so it never has more pixels (5,333 at 1,920 wide). Batch captures, schedules, MCP and the dashboard render at 1,280 by 720. The capture records the size as `captureSettings.viewport`, signed into the WACZ bundle. Captures are [compared with those of the same size](/sites/#how-wrl-decides-the-text-changed) only.

When the page goes on below the last screenshot, `render.screenshotClipped` is `true`. `render.pageHeight` is the height of the page and `render.screenshotHeight` how far down the screenshots reach. The same three fields are signed into the WACZ bundle's `captureQuality`, the verification page says it under the screenshot, and so do the certification form and MCP `get_capture`.

Before it takes the screenshot, WRL makes the window as high as the page, up to those 8,000 pixels. Many pages draw a section only while it is in the window, and in a window of 720 pixels the rest of the screenshot was blank. The first two steps, scrolling and answering the cookie banner, happen in the window the page was loaded in. Pages that grow by more than 5% of the screenshot when the window gets higher keep that window for the screenshot too, such as a page whose first section is always as high as the window. `render.windowHeight` says how high the window was. Captures made before 25 December 2026 don't have it; their window was never made higher.

Some pages are as high as the window, and their text scrolls in a box, as on docs.stripe.com. For these WRL makes the window higher by what the box hides, up to 8,000 pixels, and the screenshot shows the whole box. When a part stays hidden, `render.scrollBox` says how much of the box shows, for example `{"shown": 7944, "height": 13669}`. That happens when the box is longer than the screenshot, has the same height in any window or keeps loading more. The verification page, the dashboard, the certification form and MCP `get_capture` say so. On a page that scrolls itself, a box counts when it hides at least a tenth of the height of the page. A menu or another box narrower than half the window doesn't count, and WRL doesn't look into frames. Before 26 December 2026 the screenshot of such a page ended with the window, and the record didn't say so.

When a popup or a cookie wall covers half of the window or more, WRL holds it at the place and size it has for a visitor while the window is higher. The screenshot shows it over the first screen and the page below it. Some popups also cut the page off at the height of the window, so that nobody can scroll; for the screenshot such a page gets its whole height. The signed HTML has none of these changes. If the popup doesn't stay in place, the window keeps its usual height. Before 26 December 2026 such pages always kept it, and the screenshot could be blank below the popup.

After this screenshot WRL presses Escape once when a popup covers 30% of the window or more. If that closes the popup, WRL takes another screenshot of the top of the page, `artifacts.screenshotUncovered`, with one pixel per CSS pixel. The first screenshot stays, and the HTML is from before Escape. The [verification page](/verification/#partial-captures) says what WRL pressed. Escape doesn't close every popup. WRL doesn't press it at a login dialog, an offer to subscribe or a cookie banner it couldn't answer.

After the last screenshot WRL looks for a stretch of 300 pixels or more in one colour where the page has text. Then the capture is [partial](/verification/#partial-captures), and `render.screenshotBlank` says from where to where the screenshot is blank. The HTML has the text.

When the browser can't take a screenshot of the whole page, WRL takes one of the part in the window. When the page stops answering after the cookie banner was answered, WRL keeps the screenshot and the HTML from before that. Both are [partial captures](/verification/#partial-captures), and `render.screenshotFallback` says which of the two it was. Before 25 December 2026 such captures failed.

## Requests and Page Size

A page can make 2000 requests while WRL loads it: the page itself, its scripts, styles, images and API calls. WRL blocks any request after that and captures the page with what has loaded. Such a capture is `"renderQuality": "partial"` and its `render.subresourceLimitReached` is `true`; the field is signed into the WACZ bundle's `captureQuality`, the verification page says so in its "Page load" row, and MCP `get_capture` mentions it. Few pages get that far: front pages of large news sites make around 1000 requests. A blocked request fails at once. From the 501st on WRL leaves them without an answer, because some pages ask again at once and kept the browser too busy for a screenshot. See [Partial captures](/verification/#partial-captures).

Before 15 November 2026 the cap was 500 requests, and a page past it failed with "Page exceeded 500 subresource limit" when it finished loading within 20 seconds, and was captured as partial when it didn't.

The same happens when the page's responses add up to more than 50 MB: WRL blocks any request after that, captures the page as partial and sets `render.sizeLimitReached` to `true`, signed into `captureQuality` and shown on the verification page and in MCP `get_capture` like the request cap. WRL counts the sizes the responses announce in their `Content-Length` header, so a response without one counts as 0. Before 25 November 2026 a page past 50 MB failed with "Page exceeded 50MB size limit", but only when it got there before it finished loading; a page that passed 50 MB later, while WRL scrolled it, was captured as full.

The page's HTML has its own limit, because WRL holds it in memory to sign it and pack it into the WACZ bundle: a page whose rendered HTML is longer than 15 million characters fails. The largest HTML WRL had captured by November 2026 was under 9 MB.

## Files: PDF, JSON, images

A URL that answers with a file instead of a web page (a 2xx answer whose content type isn't HTML: a PDF, JSON from an API, an image, plain text) is recorded as a file, not rendered. The capture holds the file byte for byte, as the `resource` artifact and in the WACZ bundle, with the HTTP headers; there is no screenshot, no rendered HTML and no `text`. `captureSettings.method` is `fetch` and `render` has the file's `contentType` and size in `bytes`. A file can be up to 25 MB, because WRL holds it in memory while it signs and packs it; a larger one fails with "The file is larger than 25 MB, more than WRL fetches in one capture". Until 25 December 2026 the limit was 10 MB. When the address ends like a file, for example in `.pdf` or `.json`, WRL fetches it directly and doesn't follow redirects. Any other address is opened in the browser, and so is one that redirects or whose site turns WRL's fetch away. When the browser receives a file there, WRL records that file the same way, and `captureSettings.fetchedBy` is `browser`. When the browser receives the file as a download instead (a zip, for example), WRL fetches it directly, with the same limit. Until 26 November 2026 a PDF failed with "The page loaded but showed nothing (blank page)".

## Why Captures Fail

A failed capture has an `error` that says why, in the API status response, the capture record, the `capture.failed` webhook, the failure email and the dashboard. WRL tries a capture up to 4 times when the failure may pass on another try, waiting 10, 20 and then 40 seconds after a failed attempt, and reports the reason of the last attempt.

| Message | What happened | Retried |
|---|---|---|
| The site showed a Cloudflare bot check instead of the page | The site answered with a bot check ("Just a moment...") that didn't clear within a few seconds. WRL doesn't get around these checks. | No |
| The site showed a DataDome bot check instead of the page | The site answered with DataDome's captcha page, usually with HTTP 403. nytimes.com and etsy.com do this for WRL's browser. Until November 2026 these captures failed as a blank page. | No |
| The site showed a Cloudflare block page instead of the page | The site answered with Cloudflare's "Sorry, you have been blocked". Until December 2026 WRL signed that page as a complete capture. | No |
| The site refused WRL's browser (HTTP 403) | The site answered with HTTP 401, 403 or 451 and nothing else. X does this, see [Sites that refuse WRL or ask for a login](#sites-that-refuse-wrl-or-ask-for-a-login). | No |
| The site answered HTTP 404 with an empty page | The site answered with another error status (the number varies) and nothing else. | Only for 429 and 5xx |
| This site has no working https, and the browser WRL uses refuses such sites | The address starts with `http://` and the site doesn't work over https. Since version 154, Chrome opens such a public site only after a click on a warning, and WRL doesn't click it. | No |
| The site did not respond, possibly because it blocks automated visits or this region | The site sent nothing back at all. | No |
| Page did not finish loading within 20 seconds | The page didn't load in time. | Yes |
| The site's address could not be found (DNS) | The domain doesn't resolve. | Yes |
| The site refused the connection | Nothing accepts connections at that address. | Yes |
| The site's TLS certificate is not valid | The certificate is expired, self-signed or for another name. | No |
| The page loaded but showed nothing (blank page) | The browser loaded the page but nothing appeared. | No |
| The site answered HTTP 403 and the page showed nothing (blank page) | The site answered with an error status (the number varies) and an empty page. Sites that block automated visitors do this. | No |
| The browser showed an error page instead of the site | The browser couldn't open the page and showed its own error page. | No |
| The URL redirects to an address WRL does not capture | The redirect ended at a private address, or at one on Google's list of dangerous sites (Web Risk). The message names the reason. | Only when the host name could not be looked up |
| The browser could not take a screenshot of this page | The page loaded, but the browser couldn't capture it, the screenshot wasn't done after 90 seconds, or the page didn't answer for 30 seconds when WRL measured its height for the screenshot. A screenshot of the part in the window, which WRL tries next for 10 seconds, failed too, and so did [smaller screenshots](#screenshot-size). This happens on some pages with heavy animation or many ads. | Yes |
| The browser tab crashed on this page, often because the page needs too much memory | The browser tab running the page crashed, usually while it took the screenshot of a page with very many ads or videos. | Yes |
| The page stopped answering while WRL checked it | The page loaded, but it didn't answer the browser for 15 seconds when WRL checked that it is the site's page and not an error page or a bot check. Pages with very many ads do this. | Yes |
| The page stopped answering while WRL scrolled it | The page loaded, but it didn't answer the browser while WRL scrolled it: for 30 seconds during the scroll, or for 15 seconds when WRL made lazy images load or scrolled back to the top. | Yes |
| The file is larger than 25 MB, more than WRL fetches in one capture | The URL is a file (see above) of more than 25 MB. | No |
| The site answered HTTP 403 when WRL asked for the file | The URL is a file, and the site answered WRL's request for it with an error status (the number varies). | Only for 429 and 5xx |
| The URL redirects to a file, and WRL does not follow redirects when it fetches a file | The browser followed a redirect to a file download, and WRL's own request for the file got the redirect. | No |
| The URL starts a file download, which WRL could not fetch | The browser received the URL as a download, and WRL's own request for the file failed too. | No |
| The page's HTML is larger than 15 MB, more than WRL can sign in one capture | The rendered HTML is longer than 15 million characters. | No |
| The page stopped answering while WRL read it | The page's HTML is there, but the browser didn't hand it over in time. | Yes |
| The site closed the connection before it sent the page | The site ended the connection. Some sites do this to automated visitors. | Yes |
| WRL's browser could not open this address | Another network error between WRL's browser and the site. | Yes |
| WRL's browser stopped before the capture was done, or WRL had no browser free for this capture | A problem on WRL's side. | Yes |
| The capture was not done after 10 minutes, so WRL stopped it | The page loaded, but one of the steps after that took too long. | Yes |
| A fault at WRL, not at the site, stopped this capture | WRL had the page and couldn't store or sign it. | Yes |
| The capture failed, and WRL does not know why | An error WRL has no words for yet. | Yes |
| WRL lost track of this capture before it finished | A problem on WRL's side: the capture was still pending 24 hours after it was submitted. When an attempt had already failed, the message is that attempt's reason followed by "WRL then lost track of the capture." Submit it again. | No |
| WRL could not start this capture, because of a fault at WRL | A problem on WRL's side: WRL accepted the capture but couldn't put it in its capture queue. The request that submitted it got a 500 (MCP: "Could not dispatch capture"). Submit it again. | No |

When the files of the page add up to more than 50 MB, the message says how large the page is, for example "The files of this page add up to 272 MB". After repeated attempts it ends with "WRL tried 4 times." Failed captures don't count against your monthly quota.

A page that times out after its HTML has loaded doesn't fail, and neither does a page that makes more than 2000 requests. WRL captures it as it stands and marks it `"renderQuality": "partial"`; it is signed, timestamped and counted like any other capture. A page that answers with an error status and has content (a 404 page, a block page) doesn't fail either: the capture shows that answer and `render.httpStatus` has the status (see [Captures of an error answer](/verification/#captures-of-an-error-answer)). See [Partial captures](/verification/#partial-captures).

## Sites that refuse WRL or ask for a login

WRL opens a page as a visitor who isn't signed in, with a browser in a Cloudflare data center. Some sites refuse that browser, and many social networks show such a visitor a login instead of the page. This is what captures showed in December 2026:

| Site | What a capture shows |
|---|---|
| Telegram, public channels | The latest posts at `https://t.me/s/channel`, and one post at `https://t.me/channel/123?embed=1&mode=tme`. The address the app copies, `https://t.me/channel/123`, shows only a card of the channel. `https://t.me/s/channel/123` shows many posts, and the one you mean can be below the end of the screenshot. |
| Reddit | Subreddits on `www.reddit.com`, with their posts. `old.reddit.com` shows a login page. |
| Bluesky | Profiles, with their posts. |
| YouTube, LinkedIn, Threads | Part of the page, with a sign-in notice or dialog over the rest. |
| Instagram | The login page. |
| Facebook | A login dialog and no posts. |
| TikTok | A login dialog over a video. A profile has no list of videos. |
| X (`x.com`, `twitter.com`) | Nothing. X answers HTTP 403 and the capture fails. |

X refuses every request with the `Signature-Agent` header, which Cloudflare's browser sends to say that it is automated. WRL can't take that header out and doesn't hide what it is, so another attempt ends the same way.

The dashboard says so when you type or paste such an address, for a list before you send it. For a Telegram post and for `old.reddit.com` it offers the address that works. `POST /v1/captures` has the same text in `siteNote`, and MCP `capture_url` in a `Note:` line. The capture still runs, and one that fails is not counted.

WRL doesn't sign in anywhere, and it doesn't close login dialogs, even those with a "Close" button. The capture shows what a visitor sees first. When WRL recognizes a login dialog or a login page, the capture says so: `render.loginWall` in the API, a "Login" row on the verification page and in the dashboard. It doesn't recognize all of them, so open the screenshot before you rely on a capture.

### What you can do instead

Save the page yourself, and let WRL sign and timestamp the file. The file stays on your device. WRL gets its SHA-256 hash, a fingerprint that changes when a single byte of the file does.

On a computer:

1. Open the page in your browser, close what covers it, and reload it.
2. Print it (Ctrl+P, on a Mac Cmd+P) and save it as a PDF. Turn on headers and footers in the print dialog, so that each page of the PDF has the address and the date. Take a screenshot too, because the PDF can look different from the page.
3. Open [Your files](https://api.webresourceledger.com/ui?from=docs#/records?page=) and enter the address and when you saw the page.
4. Choose the PDF and the screenshot, click **Create record**, and download the ZIP.

On a phone:

1. Open the page in the browser of the phone, not in the app of the site if you can avoid it. The browser shows the address.
2. Take a screenshot. For the whole page, tap the preview and then **Full Page** on an [iPhone](https://support.apple.com/guide/iphone/take-a-screenshot-iphc872c0115/ios), or **Capture more** on [Android](https://support.google.com/android/answer/9075928) 12 or later. In Chrome on Android you can also [save a PDF](https://support.google.com/chrome/answer/1069693?co=GENIE.Platform%3DAndroid): **Share**, then **Print**.
3. Open [Your files](https://api.webresourceledger.com/ui?from=docs#/records?page=) in the same browser. Type in the address, because a screenshot of the whole page often doesn't show it.
4. Choose the file, tap **Create record**, and download the ZIP. Keep it somewhere safe, since WRL has no copy.

Do this on the day you see the page. If the capture is already in the dashboard, its page has the button **Sign my own screenshot or PDF**, which fills in the address. If you collect captures in a [case](/cases/#add-your-own-files), the file can go into it.

What such a record shows, and what it doesn't:

| It shows | It doesn't show |
|---|---|
| The file existed at the time of the timestamp | That the page looked like this. WRL did not open it |
| The file has not changed since | That nobody changed the page or the picture before the file was recorded |
| Which address and time you stated | That the address and the time are right |

A capture is stronger, because WRL opens the page and you can't change what it shows. If another copy of the content is on a page that WRL can open, such as a public Telegram channel or a news article that quotes it, capture that as well. [Record Your Own Files](/chat-exports/) has the details, also for chats, and says [what to give to whom](/chat-exports/#what-to-give-to-whom).

## Custom Quotas (Operators)

Operators can override the default tier quotas and the capture rate limit for individual tenants via the admin API, and limit how many schedules a tenant can have. This is useful for granting higher limits to enterprise tenants or restricting a specific tenant below the tier default.

```bash
curl -X PUT https://api.webresourceledger.com/v1/admin/tenants/acme-corp/config \
  -H "Authorization: Bearer YOUR_ADMIN_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "quotas": {
      "capturesPerMonth": 25000,
      "storageBytes": 107374182400
    }
  }'
```

```json
{
  "tenantId": "acme-corp",
  "config": {
    "quotas": {
      "capturesPerMonth": 25000,
      "storageBytes": 107374182400
    }
  },
  "updatedAt": "2026-03-23T09:00:00.000Z"
}
```

Request fields:

| Field | Type | Description |
|---|---|---|
| `quotas.capturesPerMonth` | integer | Override for monthly capture limit. Replaces the tier default. |
| `quotas.storageBytes` | integer | Override for storage limit in bytes. Replaces the tier default. |
| `schedules.maxSchedules` | integer | Maximum number of schedules. Without it there is no limit. |
| `rateLimit.capture.limit` | integer | Captures per window for this tenant. Replaces the default of 10; values above 100 are treated as 100. |
| `rateLimit.capture.period` | integer | Window length in seconds, `10` or `60`. Defaults to 60. |

A `PUT` replaces the tenant's whole configuration, so send every override you want to keep. To remove a custom override and return the tenant to their tier default, leave the field out, or set its group (for example `quotas`) to `null`; a single field set to `null` is rejected with `400`. `GET /v1/admin/tenants/{tenantId}/config` shows the current configuration.
