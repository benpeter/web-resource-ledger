---
layout: layouts/doc.njk
title: Crawl a Website
description: Capture a whole website from one address. WRL follows the links, reads the sitemap, keeps to robots.txt and signs a capture of each page.
---

# Crawl a website

A crawl captures a whole website. You give WRL one address and a page limit. WRL captures that page, follows its links, captures the pages they lead to, and goes on until it has all pages or reaches the limit. Each page becomes a normal capture with its own signature, timestamp and verification page.

A crawl can also work through a list of up to 10,000 addresses without following links.

## Start a crawl

In the [dashboard](https://api.webresourceledger.com/ui#/crawls), open **Crawls**, choose **New crawl** and enter the address. Before you start, the form shows how many pages the sitemap lists, how long the crawl takes and what it costs at most.

With the API, you need a key with the `capture` scope (see [Authentication](/authentication/)):

```bash
curl -X POST https://api.webresourceledger.com/v1/crawls \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://old.example.edu/",
    "maxPages": 300,
    "name": "old.example.edu before shutdown"
  }'
```

The answer is `202 Accepted` with the crawl and an estimate. These are its main fields:

```json
{
  "id": "crl_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
  "status": "running",
  "maxPages": 300,
  "counts": { "found": 1, "queued": 1, "capturing": 0, "captured": 0, "failed": 0, "leftOut": 0 },
  "dashboardUrl": "https://api.webresourceledger.com/ui#/crawls/crl_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
  "estimate": {
    "captures": 300,
    "atMost": true,
    "minutes": 30,
    "cost": { "currency": "EUR", "amount": 5, "qualifiedTimestamps": 0 },
    "free": { "perMonth": 200, "leftThisMonth": 200 },
    "hasPaymentMethod": true
  }
}
```

The first pages start within a minute. AI agents can use the MCP tool [`start_crawl`](/mcp/#start-crawl). To see the estimate before you start, send the same body to `POST /v1/crawls/estimate`. It captures nothing.

To put every capture of the crawl into a [case](/cases/), choose the case in the form or send `caseId`. A case holds 500 captures and file records, so the page limit has to fit into the room it has left. Pages that fail are in the case too, with the reason. After the crawl, **Add all captures to a case** on its page does the same for up to 500 captures.

Don't use this to monitor people. The [terms](https://webresourceledger.com/terms) don't allow it.

## What a crawl captures

| Setting | What it does |
|---|---|
| `scope` | `host`, the default, takes pages on the host you start from. `subdomains` also takes the hosts below it, such as `blog.example.com` for `example.com`. `list` captures the addresses in `urls` and follows no links |
| `maxPages` | The most pages the crawl captures, 100 unless you set it, at most 10,000. Failed pages count too |
| `pathPrefix` | Only pages below this path, for example `/docs/` |
| `maxDepth` | How many links away from the start a page can be. 1 is the start and the pages it links to |
| `sitemap` | `false` leaves the sitemap out. Otherwise WRL also captures the pages it lists |
| `robots` | `ignore` captures pages that `robots.txt` forbids. It works only on sites whose [ownership you verified](/site-ownership/) |
| `qualifiedTimestamp` | `true` adds a [qualified timestamp](/legal-evidence/#turn-on-qualified-timestamps) to each capture of the crawl, `false` adds none. Without it, your account setting applies |

`example.com` and `www.example.com` are the same website for a crawl. The start address is captured even if it is outside `pathPrefix`. You can give up to 100 start addresses in `urls`.

WRL takes the pages closest to the start first. If the crawl reaches its page limit, you have the start page and the pages it links to before the ones further down. The links come from the HTML that the browser had after the page loaded, so links that a script added are followed too.

Links to other websites are counted and not followed. Some addresses on the site itself are left out as well, because they are not pages or never end:

- images, audio, video, archives, programs, fonts, scripts, style sheets and feeds, judged by the file extension
- links that do something: login pages of WordPress, "add to cart", "reply to comment", "log out"
- addresses of more than 2,048 characters, with more than 20 folders, or with the same folder three times
- query strings on one path after the first 50, which is what a calendar or a filter list produces

PDF and office files are captured, as files of up to 25 MB. The list of pages names each address that was left out, with the reason.

## Which addresses count as the same page

Many sites link to one page under several addresses. A crawl captures it once. These differences don't count:

- `http` or `https`, `www.` or not, and a slash at the end
- `index.html`, `index.htm`, `index.php`, `default.asp` and `default.aspx` at the end of a path
- everything after `#`
- tracking and session parameters: `utm_...`, `gclid`, `fbclid`, `msclkid`, `mc_cid`, `mc_eid`, `_ga`, `_gl`, `phpsessid`, `jsessionid` and `sid`
- the order of the other parameters

Upper and lower case do count, because on many servers `/About` and `/about` are two pages.

When an address redirects to another page of the site, WRL captures that page once. The page it leads to is in the list with the reason `duplicate`, and `duplicateOf` names the address that has the capture.

## robots.txt and the load on the site

WRL reads the `robots.txt` of each host before it follows links there, and leaves out the pages it forbids. The addresses you name yourself are captured either way, as they would be with a single capture. If `robots.txt` answers with a server error or not at all, WRL tries again for 10 minutes and then leaves the pages of that host out.

A crawl starts at most 10 pages a minute on one host, over all WRL accounts together. It starts fewer if:

- `robots.txt` has a `Crawl-delay`. With 30 seconds, WRL starts 2 pages a minute.
- the site answers with HTTP 429 or 503. WRL then starts 1 page a minute for as long as the `Retry-After` header says, up to an hour, or for 10 minutes without that header.

If a host refuses five pages in a row (HTTP 401, 403, 429 or 503, a bot check, or no answer), the crawl captures nothing more there. If that was the only host, the crawl ends with the status `stopped`.

On hosts you have [verified as yours](/site-ownership/), WRL ignores `Crawl-delay` and the 10 pages a minute over all accounts. Only the pace of your own account applies, unless the site answers with 429 or 503.

## While it runs

You can close the page. When the crawl is done, WRL sends you an [email](/notifications/) if it took longer than 5 minutes. A [webhook](/webhooks/#crawl-complete) can tell your own system. At 10 pages a minute, the most WRL starts for an account, 300 pages take half an hour and 10,000 pages take about 17 hours. Crawls and [schedules](/schedules/) of one account share that pace.

WRL captures up to 20 pages of crawls and schedules at the same time, over all accounts. The next page is one of the account with the fewest pages in progress, then of the one that has waited longest, and the crawls of an account take turns in the same way. When all places are taken, the page of the crawl says **Waiting for other captures**. The crawl goes on by itself.

The time left comes from the pages the crawl has started so far. It gets longer when WRL finds more pages, and there is none while the crawl waits.

The page of the crawl in the dashboard shows the progress and lists the pages. Over the API:

```bash
curl https://api.webresourceledger.com/v1/crawls/crl_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6 \
  -H "Authorization: Bearer YOUR_API_KEY"

curl "https://api.webresourceledger.com/v1/crawls/crl_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/pages?state=failed" \
  -H "Authorization: Bearer YOUR_API_KEY"
```

| Status | Meaning |
|---|---|
| `running` | Pages are waiting or being captured. `waitingForOthers` is `true` when none has started for a few minutes, because other captures are running |
| `waiting` | The captures of this month are used up |
| `complete` | All pages have been tried, or the page limit is reached |
| `cancelled` | You cancelled it |
| `stopped` | WRL ended it early. `endReason` says why |

`GET /v1/captures?crawl_id=...` lists the captures of a crawl. The dashboard also saves the list of pages as a CSV file, with the address, the title, the result, the time, the bundle hash and the verification link of each page.

To stop a crawl, choose **Cancel crawl** or call `POST /v1/crawls/{crawlId}/cancel`. Captures in progress finish, and everything captured so far stays.

If the page limit was too low, the page of the crawl has a button that captures the pages WRL found and didn't get to.

## Repeat a crawl on a schedule

To capture the whole website every week, for example, choose **Put on a schedule** on the page of a finished crawl, or send `crawl` when you [create a schedule](/schedules/#crawl-a-website). Each run captures all pages again. After the run, WRL says which pages are new, changed or gone since the run before.

## The signed list

When a crawl ends, WRL signs a list of its pages. Each capture shows what one page said. The list shows which captures belong together, how the pages were chosen, and which pages failed or were left out, with the reason. A crawl that was cancelled or stopped gets one too.

**Signed list** on the page of the crawl opens the page that checks it. The address is in the email and in the API (`verifyUrl`), and it works without an account:

| Check | What it compares |
|---|---|
| List unchanged | The list and the SHA-256 hash that WRL signed |
| Signature | The hash and WRL's public key |
| Timestamp | The hash and the time an independent authority signed (RFC 3161) |
| Captures match the list | The hash of each capture and the one in the list |

If WRL withholds a capture later, because the page was found to be unsafe, the last check says how many are no longer available, and the list stays valid.

When you delete a capture of the crawl, WRL takes the address of its page out of the crawl and signs the list again, usually within a few minutes. The new list has the capture under `deleted`, with its ID, its hashes and the day. A ZIP that somebody downloaded before still has the address.

That page also has the list as a ZIP file. With Node.js you can check the file on your own computer:

```bash
curl -OJ https://api.webresourceledger.com/v1/crawls/crl_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/manifest

npx @w-r-l/verify wrl-crawl-old-example-edu-20261228T092600Z.zip --origin https://api.webresourceledger.com
```

In the ZIP, `crawl.json` is the list:

| Field | What it has |
|---|---|
| `crawl` | Start addresses, settings, times, how the crawl ended, and per host what `robots.txt` and the sitemap answered |
| `counts` | Pages found, captured, failed and left out |
| `captures` | For each captured page the address, the address after a redirect (`finalUrl`), the time, the HTTP status, the page that linked to it, `captureId`, `verifyUrl`, the `bundleHash` of the capture and the hash of its WACZ file (`waczSha256`) |
| `failed` | The address and the error |
| `leftOut` | The address and the reason, as in `GET /v1/crawls/{crawlId}/pages` |
| `deleted` | Only if you deleted captures of the crawl: `captureId`, `capturedAt`, `bundleHash`, `waczSha256` and `deletedAt` of each. `counts` stays as it was when the crawl ended |

This command checks the list and not the captures behind it. To check one of them, run it with the `verifyUrl` of the capture.

The list has the pages WRL found. A page that nothing links to is missing, and the list can't say so. The name you gave the crawl is not in it, but all addresses are: anyone who has the link can read them.

If the timestamp authority doesn't answer, WRL tries for 10 minutes and then signs the list without a timestamp. When the captures of a crawl get [qualified timestamps](/legal-evidence/#turn-on-qualified-timestamps), the list gets one as well, at no charge.

## When the free captures run out

Each page uses one capture. With 200 free captures and no payment method, a crawl of 500 pages captures 200 and then waits. WRL emails you when that happens. The crawl goes on by itself when you add a payment method or when the next month starts. After 7 days of waiting it ends, and the pages that are left are listed with the reason `quota`.

An account with a payment method and a [monthly limit](/limits/#monthly-limit) waits in the same way when the limit is reached, until you raise it or the next month starts.

A crawl costs what its captures cost: €0.05 for each one after the free ones, less at volume (see [pricing](https://webresourceledger.com/#pricing)).

## What a crawl can't reach

- Pages behind a login. WRL has no account on the site.
- Pages that no link and no sitemap leads to. Add their addresses to `urls`.
- Links that appear only after a click or while scrolling, such as "Load more", and links inside web components with a shadow DOM.
- Pages behind a bot check. WRL doesn't get around those, and the capture fails with that reason.

A crawl is also not an offline copy to click through. Each capture has the HTML and a screenshot of one page, without the images and style sheets as files.

## For site owners: keep WRL out

WRL reads `robots.txt` before it follows links. To keep its crawler out of your site, add:

```
User-agent: WebResourceLedger
Disallow: /
```

`Crawl-delay` works too. A person can still capture a single page of your site by naming its address, the same way they could take a screenshot of it.

## Limits

[Limits & Quotas](/limits/#crawls) has the numbers: pages, start addresses, hosts, links per page and the longest time a crawl can take. The [API Reference](/api-reference/) describes each field.

## Related

- [Preserve a website before it goes offline](/use-cases/preserve-a-site/), step by step
- [Sites and Page History](/sites/) for the captures of one website, grouped by page
- [Capture on Publish](/capture-on-publish/) to capture pages of your own site when they change
- [Batch Captures](/batch/) for up to 20 addresses in one request
