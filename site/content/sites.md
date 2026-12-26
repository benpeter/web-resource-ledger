---
layout: layouts/doc.njk
title: Sites and Page History
description: See the captures you have of one website grouped by page, with how many versions each page has and the state of its latest capture.
---

# Sites and Page History

A site is the captures your account has of one host, such as `example.com`. You don't create it: every capture belongs to the site of its URL, whether you made it by hand, in a batch, by a schedule or through MCP. `http` and `https` captures of a host are the same site, but `http://example.com/about/` and `https://example.com/about/` are two pages: the dashboard and `list_site_pages` mark the first "(http)". `www.example.com` and `example.com` are two sites.

The site view groups those captures by page (one URL) and answers three questions per page: how often it was captured, how often its text changed, and whether its latest capture is in order.

## Pages, captures and versions

For each page WRL counts:

- **Captures**: the complete captures of the URL.
- **Versions**: how many different texts those captures show in a row. A page captured five times whose text changed once has two versions. If the text goes back to an earlier wording, that counts as a new version too. The oldest capture you have starts version 1. Each window size has its own versions, and the list shows the highest number.
- **Last change**: when the current version was first seen. For a page whose text never changed, that is its first capture.

Captures made before WRL compared texts for every capture (November 2026) get their text hash in the background from their stored HTML, a few each minute, oldest first. Until then they count as part of the version before them.

### How WRL decides the text changed

Each capture is compared with the one before it of the same URL in your account, made in a window of the same size. A page can have other words on a phone, so a capture with [`viewport`](/limits/#screenshot-size) set to 390 by 844 is compared with the last one of that size, not with one at the usual 1,280 by 720.

Captures on which the site refused WRL (HTTP 401, 403, 429 or 503) or showed only a login form don't show the page. They are no version of it, and no capture is compared with them. A page that answers 404 or 500 does start a new version.

WRL takes the rendered HTML from the capture, then:

1. removes comments and the `script`, `style`, `noscript` and `template` elements with their content,
2. replaces every remaining tag with a space,
3. decodes `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, `&nbsp;` and numeric references such as `&#8364;`,
4. collapses every run of whitespace into one space and trims both ends,
5. hashes the result as UTF-8 with SHA-256.

When the two hashes are the same, the text is the same. When they differ, WRL compares the two texts again without the [notices of consent tools](#cookie-and-privacy-notices), and the text changed if they still differ. For a file capture, such as a PDF, WRL hashes the file itself. The HTML is in the signed bundle of each capture, so you can recompute the hash yourself.

The text itself is at `/v1/captures/{id}/artifacts/text`, and its SHA-256 is the hash.

This ignores a new tracking script, a reordered attribute or a response header that differs on every request, which the HTML and header comparisons in [change detection](/webhooks/#change-detection-conditional) report as changes. It doesn't ignore text that changes on every load, such as a clock or a rotating quote: such a page gets a new version with each capture. To see what differs between two captures, compare them: [Page history](#page-history) shows how, and the [API reference](/api-reference/#diffCaptures) has every option.

The comparison works on text only. When a price is part of an image, a new price changes the screenshot but doesn't start a new version.

Text that the page hides counts too, such as the answers of an FAQ, the yearly prices behind a switch or a second menu for phones. One click shows it, and on many pages most of the words are hidden that way. Emails, events and [Recent changes](#recent-changes) [say so](/change-notifications/#text-that-the-page-hides) when only hidden text changed, and your change notifications can [leave it out](/change-notifications/#ignore-small-changes). It starts a new version of the page in any case.

### Cookie and privacy notices

Which notice a page shows, and with which words, can depend on the city WRL opens it from and on whether WRL could decline it. So a change in the box of a well-known consent tool is no change of the page: it starts no new version and sends no notification. WRL knows the boxes of OneTrust, Cookiebot, Usercentrics, Didomi, Sourcepoint, TrustArc, Osano, Quantcast, consentmanager, CookieYes, Complianz, Klaro, Termly, tarteaucitron, HubSpot, Borlabs, Axeptio, CookieScript, iubenda, Cookie Notice, Moove, CookieFirst, CookieHub, Cookie Information, Ketch, Transcend, Shopify and Google, by the id or class of their container. The [list](https://github.com/benpeter/web-resource-ledger/blob/main/src/consent-boxes.js) is in the source code.

The capture keeps the notice: it is in the HTML, in the text and in its hash, and the comparison of two captures shows it. Captures of one version can therefore have different hashes. A notice that a site made itself is compared like the rest of the page.

### Recompute a hash

WRL applies the steps to the HTML as a string of characters, without parsing it. A comment runs from `<!--` to the next `-->`, a dropped element from its start tag to the next end tag of the same name in upper or lower case, and a tag from `<` to the next `>`. The six named entities are decoded in upper or lower case. Any other named entity, such as `&euro;`, is left as written. Whitespace is what `\s` matches in JavaScript, which includes the no-break space. The hash is written as `sha256:` followed by 64 hexadecimal digits.

This script prints the hash for a capture ID. It reads the capture's `html` artifact, which needs no API key, and runs on Node.js 18 or later without packages:

```js
// node text-hash.mjs cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6
import { createHash } from 'node:crypto';

const id = process.argv[2];
const res = await fetch(`https://api.webresourceledger.com/v1/captures/${id}/artifacts/html`);
if (!res.ok) throw new Error(`No HTML for ${id}: HTTP ${res.status}`);
const html = await res.text();

const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const text = html
  .replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (match, ref) => {
    if (ref[0] !== '#') return named[ref.toLowerCase()] ?? match;
    const code = /^#x/i.test(ref) ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  })
  .replace(/\s+/g, ' ')
  .trim();

console.log('sha256:' + createHash('sha256').update(text, 'utf8').digest('hex'));
```

Run it for two captures of a page. When it prints the same hash twice, the two captures show the same text.

## First seen and last seen

For each page WRL gives the time of the first capture (`firstCaptureAt`), of the latest capture (`lastCaptureAt`) and of the last change (`lastChangeAt`). The current version was first seen at the last change and last seen at the latest capture. An earlier version was last seen at the capture before the one that showed a new text.

These are the times WRL made the captures, the same time as on the verification page and the certificate. The request can be earlier: a capture usually takes about a minute, and longer when WRL has to try again. WRL doesn't know when you published a text or took it down. Between the last capture of one version and the first capture of the next, the text changed at a moment WRL didn't see, and a wording that was online only between two captures is not on record at all. That is the reason to capture [when you publish](/capture-on-publish/): each new text then has a capture from its first minutes.

### What a page said on a date

The [page history](#page-history) answers it: with `at`, it names the last capture by that time and the first one after it, and says whether both show the same text. When they do, you can state that the page had this text before the date and after it; WRL has nothing from the time between them. When they don't, the text changed somewhere between the two captures, and WRL can't say on which side of your date. When one of the two has no text hash yet, `sameText` is `null` and the dashboard says WRL has not compared them; compare the two captures yourself. It is `null` too when there is no capture on one side of the date. `before` and `after` carry the `httpStatus` the site answered with; 400 or above is an error answer of the site, not the page, and MCP `get_page_history` says so.

## Page states

The state comes from the latest capture of the page, of any status:

| State | Dashboard | Meaning |
|---|---|---|
| `on_record` | On record | The latest capture is complete and in order |
| `capturing` | Capturing | A capture is still pending |
| `failed` | Failed | The latest capture failed. [Why captures fail](/limits/#why-captures-fail) lists the reasons |
| `error_status` | HTTP 404 (the status) | The site answered the latest capture with HTTP 400 or above, for example a 404 page. [Captures of an error answer](/verification/#captures-of-an-error-answer) explains what such a capture shows |
| `partial` | Partial | The latest capture is a partial render. [Partial captures](/verification/#partial-captures) explains what is missing |
| `quarantined` | Quarantined | The URL was flagged as unsafe |
| `not_captured` | Not captured | Dashboard only: the last site check listed the page in the sitemap and left it for a later check |
| `out_of_date` | Out of date | Dashboard only: the page's `<lastmod>` in the sitemap is later than its latest capture, and the last check left it for a later one |

`failed`, `error_status` and `partial` together are the pages that need attention.

## Find a capture

[Captures](https://api.webresourceledger.com/ui#/captures) in the dashboard lists all captures of your account, newest first. Above the list you choose what it shows:

- **Find by word or address** finds the captures whose page has your words, and those whose address contains them:
  - All words have to be on the page, in any order. `surcharge december` finds a page that has both. The last word can be the beginning of one.
  - Words in quotation marks have to stand together: `"fuel surcharge"`.
  - Upper and lower case are the same, and letters with and without accents too.
  - An address can be any part of the host or the path, such as `example.com` or `/pricing`, or one you paste.

  Under a capture you see the words around the match. WRL searches the title and the first 100,000 characters of a page's text. It finds a file such as a PDF by its address only.
- The buttons **Captured**, **Failed** and **Changed** show only those captures. A failed one has the reason in its row. A changed one has a different text than the capture of the same page before.
- **From** and **To** are days in UTC. Both days count.

All of them work together. The choice is part of the page's address, so you can bookmark it: `https://api.webresourceledger.com/ui#/captures?show=failed&from=2026-11-01` lists what has failed since 1 November. When you open a capture and go back, the list has the same rows and is where you left it.

When you come back after more than four hours, a line above the search box says what is new: "Since December 1 at 14:05 UTC: 528 new captures, 71 failed, 12 changed". Select a number to list these captures. The time is when you last opened the list in this browser. The browser keeps it, so another browser has its own. The line needs a sign-in; with an API key it doesn't appear.

Tick captures to put them into a [case](/cases/). A bar above the list has the number of ticks, **Tick all shown** and the case to add them to.

If you know the website but not the page, start with **Sites**. It lists every website you captured, and a page's history has the answer to "What did this page say on" a day.

In a [case](/cases/#find-in-a-case) the same search covers its captures and your notes.

With the API, `GET /v1/captures` takes `q` for the search, and `url_contains`, `status`, `changed`, `created_after` and `created_before`; the [API reference](/api-reference/) has them all.

## In the dashboard

**Sites** in the [dashboard](https://api.webresourceledger.com/ui#/sites) lists all websites you captured, each with the date of its last capture. With more than ten there is a box to find one. Above the list it says how many sites are set up, such as "7 of 10 sites are set up". A site whose sitemap a check has read shows what its page shows, such as "36 pages in the sitemap · 2 captured"; the others show the pages with a complete capture and the captures, such as "7 pages captured · 7 captures". Sites with settings come first under **Your sites**, each with a second line: whether the sitemap is checked once a day and a publish hook is set up, how many pages need attention and whether its ownership is confirmed. The rest follow under **Other websites you captured**. When at least one of them has three or more pages, the sites with one or two pages are folded into a line below the list, such as "12 other sites with 1 or 2 pages". Select it to see them.

A site's page starts with its totals: pages, captures, how many pages need attention, the last text change and the last capture. Once a check has read the sitemap, the totals start with the pages in the sitemap, how many pages have a complete capture, how many have none ("34 not captured") and how many pages with captures the sitemap doesn't list. When the server kept only the first 100 pages a check left out, the filter says **Not captured (100+)**. Below is the tree of the site by URL path. A folder such as `blog/` adds up the pages under it. A folder with only one page under it is shown as that page, and numbers in paths sort by value, so `/page2` comes before `/page10`. A page row has the path, the state, the number of captures and versions, when the text last changed (if it ever did) and the date of the last capture. The path opens the page's history.

A page that failed, answered with an HTTP error or rendered only in part has **Capture again** and a **Why?** link to the reasons; a page in the sitemap without a capture has **Capture now**. Both start one capture of that page, which counts like any other capture. The page history has **Capture again**, which does the same.

**Download pages (CSV)** next to **Settings** gives one row per page of the tree, in URL order: its state, the number of captures and versions, the first and last capture, the last text change and the latest capture with its HTTP status, verification link and page title. Pages a check left out are in it with empty capture fields.

**Add all captures to a case** puts every capture of the site into a [case](/cases/), or only those since a day.

The buttons **All pages**, **Needs attention** (with the number of such pages) and **Changed** (pages whose text changed at least once, with their number) choose what is listed. **Find a page** filters by a part of the path, such as `/pricing`, or by a full URL of the site. With a filter or a search, the pages are listed without folders. The tree shows up to 5,000 pages of a site.

**Add a site** on the list of sites and a site's **Settings** page keep a site current from the dashboard. [Capture on Publish](/capture-on-publish/#set-up-a-site) describes both. A site with settings says above its tree what starts captures of it (the daily check, the publish hook and when it was last called), shows the result of the last check (or that a check is queued, and updates by itself until the check has run and its captures have completed) and has a **Check the sitemap now** button with its cap. A site without settings says that its record is not kept current and has **Set up this site** in place of that button, which opens Add a site with the address filled in. The page of a host your account has no captures of and no settings for offers only **Set up this site**. **Not captured** lists the pages the last check left for later, up to 100 of them. `settings.lastCheck.leftOutCount` in `GET /v1/sites/{host}` has the full number. **Not in the sitemap** lists the pages with captures (failed ones too) that the last check's sitemap didn't list: removed or renamed pages, or pages captured by hand under another address. Their rows say "not in the sitemap", and their captures stay on record. `settings.lastCheck.notInSitemap` has up to 100 of them and `notInSitemapCount` the full number; both are null when the sitemap was longer than a check reads.

Above the filter buttons, **Recent changes** lists the last ten captures whose text differs from the capture of the same page before, newest first, each with the page, its version, a link to the comparison and up to three places of the page that differ. **Show older changes** loads the next ten. The list is hidden while the site has no changes.

A page's history lists its versions with their captures, answers "What did this page say on" a day and downloads as CSV; see [Page history](#page-history). The capture page links to it under **Compare Captures**. **Compare with another capture** there lists the captures of the page, newest first and up to 5,000, and opens the comparison with the one you choose.

## Through the API

List your sites. Sites with settings come first, then the others by number of pages:

```bash
curl https://api.webresourceledger.com/v1/sites \
  -H "Authorization: Bearer $WRL_API_KEY"
```

```json
{
  "data": [
    {
      "host": "example.com", "pages": 298, "captures": 1204, "capturedPages": 297, "sitemapPages": 312,
      "lastCaptureAt": "2026-11-29T06:00:41.000Z",
      "keptCurrent": { "onPublish": true, "dailyCheck": true }, "attention": 2, "ownership": "confirmed"
    },
    {
      "host": "news.example.org", "pages": 3, "captures": 3, "capturedPages": 3, "sitemapPages": null,
      "lastCaptureAt": "2026-11-20T09:12:05.000Z",
      "keptCurrent": null, "attention": null, "ownership": null
    }
  ],
  "used": 1,
  "limit": 10
}
```

`pages` counts every URL with a capture, failed ones too, and `capturedPages` those with a complete capture. `sitemapPages` is the number of pages on the host that the last site check read in the sitemap, or `null` when there was no check or it could not read the sitemap. `keptCurrent` says whether a site with settings has a publish hook (`onPublish`) and the daily check; it is `null` for a site without settings. `attention` counts the pages that need attention, for sites with settings only. `ownership` is the status of the [ownership verification](/site-ownership/) of the host, or `null`. A site with settings and no capture yet is listed with 0 pages. `used` is the number of sites with settings and `limit` how many your account can have: 10, or 100 with a payment method.

`GET /v1/sites/{host}` gives the same `pages` and `capturedPages` for one site.

Before you set a site up, count the pages its sitemap lists, the way a check reads it (up to 50 child sitemaps and 5,000 URLs, only this host). It captures nothing and creates no settings:

```bash
curl -X POST https://api.webresourceledger.com/v1/sites/example.com/sitemap \
  -H "Authorization: Bearer $WRL_API_KEY"
```

```json
{ "host": "example.com", "sitemapUrl": "https://example.com/sitemap.xml", "pages": 312, "newPages": 298, "withLastmod": 312, "otherHosts": 0, "topOtherHost": null, "truncated": false }
```

`newPages` are the pages your account has no capture of, which a first run captures. `otherHosts` counts the URLs on other host names, which a check leaves out, and `topOtherHost` names the most frequent of them: when a sitemap lists only `www.example.com` pages, Add a site offers to read it for that name. Send `{"sitemapUrl": "..."}` for another sitemap; without it WRL reads the site's sitemap from its settings, else `/sitemap.xml`. It counts toward the 10 sitemap reads a minute of `POST /v1/sitemap`.

`GET /v1/sites/example.com` gives the totals of one site and the number of pages per state. List the pages of a site in URL order:

```bash
curl "https://api.webresourceledger.com/v1/sites/example.com/pages?prefix=/pricing" \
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
        "title": "Pricing",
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
| `state` | `on_record`, `capturing`, `failed`, `error_status`, `partial`, `quarantined`, `attention`, or `changed` (pages whose text changed at least once) |
| `prefix` | Only pages whose path starts with this, such as `/blog/` |
| `limit` | Pages per answer, 1 to 5,000, default 1,000 |
| `after` | Pass `next` from the previous answer to get the following pages |

`last` is the latest capture of the page, of any status. Its `verifyUrl` is `null` when that capture is not complete, since only a complete capture has a verification page.

`GET /v1/captures?host=example.com` lists the captures of one site, newest first. The [API reference](/api-reference/) has every field.

## Page history

The history of one page lists its versions, newest first: when each was first and last seen, its captures with how they were started (on publish, by a site check, by a schedule, by a crawl or by request) and their verification pages, and a comparison with the version before. The versions of captures in another window than 1,280 by 720 name it, as in "Version 1 · window 390 x 844", and are counted from 1. Captures on which the site refused WRL or showed only a login form are listed apart under "Captures without the page" (`withoutPage`), and so are captures that did not complete. Both belong to no version. First and last seen are the times WRL made the captures: it knows nothing about the page between two captures. Each capture has two times. `completedAt` is when WRL made it, the time that the dashboard, the CSV file, the verification page and the certificate give. `createdAt` is when it was requested.

In the dashboard, a page in the site tree opens its history. Dates on the Sites pages are in UTC. "What did this page say on" takes a day, and optionally a time in UTC, and names the last capture by the end of that day (or by that time), the first one after it in a window of the same size, and whether both show the same text. When a capture recorded an error answer of the site (for example a 404 page), the history marks its version as an error answer, and the answer to the question says so and names the last capture before it. "Download history (CSV)" gives one row per complete capture, oldest first, with the columns `captured_at`, `capture_id`, `url`, `version`, `source`, `text_hash`, `bundle_hash`, `http_status`, `render_quality`, `verify_url`, `window` and `title`, the page's title at the time. `version` is empty for a capture without the page. "Compare with version 1" opens the two captures side by side, with the text changes and the screenshots first and a link back to the history.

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
      "viewport": { "width": 1280, "height": 720 },
      "textHash": "sha256:9f2c...",
      "firstSeenAt": "2026-11-27T15:02:10.000Z",
      "lastSeenAt": "2026-11-29T06:00:41.000Z",
      "changeFromPrevious": { "baseId": "cap_...", "targetId": "cap_...", "diffUrl": "https://api.webresourceledger.com/v1/captures/cap_.../diff/cap_..." },
      "captures": [
        { "id": "cap_...", "title": "Pricing", "createdAt": "2026-11-29T06:00:04.000Z", "completedAt": "2026-11-29T06:00:41.000Z", "source": "check", "scheduleId": null, "renderQuality": "full", "httpStatus": 200, "textHash": "sha256:9f2c...", "bundleHash": "sha256:4b7e...", "verifyUrl": "https://api.webresourceledger.com/v1/verify/cap_..." }
      ]
    }
  ],
  "withoutPage": [],
  "attempts": [],
  "truncated": false,
  "at": {
    "requested": "2026-10-05T23:59:59.999Z",
    "before": { "id": "cap_...", "createdAt": "2026-10-01T06:00:12.000Z", "completedAt": "2026-10-01T06:00:55.000Z", "version": 3, "httpStatus": 200, "viewport": { "width": 1280, "height": 720 } },
    "after": { "id": "cap_...", "createdAt": "2026-10-08T06:00:09.000Z", "completedAt": "2026-10-08T06:01:02.000Z", "version": 3, "httpStatus": 200, "viewport": { "width": 1280, "height": 720 } },
    "sameText": true
  }
}
```

`at` takes a date (the end of that day in UTC) or an ISO 8601 time with `Z` or an offset, such as `2026-10-05T12:00:00Z`. The history covers the latest 5,000 captures of a page. Each capture has its `bundleHash`, the same value as `wacz.bundleHash` of the capture, so each row of the history ties to its signed WACZ file.

To see what changed between two versions, add `?include=text` to the `diffUrl`. The answer then has a `text` section that compares the page text word by word, without markup: a changed price shows as one removed and one added word. In the dashboard, "Compare with version 3" opens the same comparison with a "Text Changes" section. It shows the text changes, the screenshots and the headers first and loads the HTML comparison after them. When most of the text is different, as on the home page of a news site, the screenshots come first, and the old and new passages stand whole next to each other instead of single marked words.

For two captures whose HTML is over 200 KB together, WRL compares the HTML line by line. Smaller pages are compared character by character. Either way a line in the answer is cut at 2,000 characters. When the HTML of one capture is over 2 MB, WRL compares the text and not the HTML. A text of more than 500 KB is not compared either. A part that WRL did not compare has `"compared": false` in the answer, and the dashboard says "not compared" with the reason. `changed` is then `true` when WRL knows that the two are not the same.

## Recent changes

`GET /v1/sites/{host}/changes` answers "what changed on my site lately" for all pages at once: the captures whose text differs from the capture of the same page before, newest first. The [same captures are compared](#how-wrl-decides-the-text-changed) as in the page history.

```bash
curl "https://api.webresourceledger.com/v1/sites/example.com/changes?since=2026-11-01" \
  -H "Authorization: Bearer $WRL_API_KEY"
```

```json
{
  "host": "example.com",
  "changes": [
    {
      "url": "https://example.com/pricing",
      "path": "/pricing",
      "at": "2026-11-27T15:02:10.000Z",
      "captureId": "cap_...",
      "version": 4,
      "previousCaptureId": "cap_...",
      "places": [
        { "before": "Team plan $49 per month, billed yearly", "after": "Team plan $59 per month, billed yearly" }
      ],
      "placeCount": 1,
      "hiddenOnly": false,
      "diffUrl": "https://api.webresourceledger.com/v1/captures/cap_.../diff/cap_...",
      "verifyUrl": "https://api.webresourceledger.com/v1/verify/cap_...",
      "httpStatus": 200,
      "viewport": { "width": 1280, "height": 720 }
    }
  ],
  "nextBefore": null
}
```

`since` takes a date (the start of that day in UTC) or a time in the same form as `at`. `limit` is 1 to 200 (50 by default); when there are more, pass `nextBefore` as `before` for the next page. A page holds more than `limit` changes when several share the time of its last one, so the next page misses none of them. `version` is the same number as in the page history. A page's first capture is never a change. `places` shows up to three places of the page that differ, each with up to 160 characters before and after, those with a price first, and `placeCount` says how many there are in all. The list is empty, and the number `null`, for an error answer and the first capture after it, for a file or a page with more than 500 KB of text, and for changes from before WRL kept them. `hiddenOnly` is `true` when only [text that the page hides](/change-notifications/#text-that-the-page-hides) changed, and `null` when WRL doesn't know. A place that is hidden has `"hidden": true` and comes after the others. `httpStatus` is the status the site answered the capture with; a change to an error answer (400 or above) is the site failing, not an edit, and the dashboard shows the status next to it. For a site with settings, the [weekly digest](/notifications/) email says on how many pages the text changed in the past week and names the five most recent.

## Keep a site current

A site's record only grows when its pages are captured again. [Capture on Publish](/capture-on-publish/) sets up a publish hook for your deploy platform or CMS and a daily check of your sitemap.

## Prove that you own a site

A site in your account says nothing about who runs it, since anyone can capture public pages. [Verify Site Ownership](/site-ownership/) shows how to prove that your account controls a host, with a file on the site or a DNS TXT record.

## Through MCP

`list_sites`, `list_site_pages`, `get_page_history` and `list_site_changes` answer the same questions for an AI agent, and `check_site` captures pages of a site; see [MCP](/mcp/#sites).

## Limits

| Limit | Value |
|---|---|
| Sites listed by `GET /v1/sites` | 1,000 hosts |
| Pages per answer of `GET /v1/sites/{host}/pages` | 5,000 |
| Pages in the dashboard's tree | 5,000 per site |
| Sites with settings per account | 10 |

A site is one host. WRL doesn't group `www.example.com` with `example.com`, and it has no site for a part of a host such as `example.com/blog/`: use `prefix` or open the folder in the tree. A site check doesn't follow links. A page is on record only if something captured it: you, a batch, a schedule, a crawl, the publish hook or a check of the sitemap. For a site without a sitemap, use a [crawl](/crawls/). [Capture on Publish](/capture-on-publish/) has the limits of the hook and of checks.

## Related

- [Keep a record of your own website](/use-cases/website-record/) for the setup from start to end
- [Crawls](/crawls/) to capture a website once by following its links
- [Batch captures](/batch/) to capture all pages of a sitemap once
- [Schedules](/schedules/) to capture pages again on a timetable
- [Change Notifications](/change-notifications/) to get an email when a page of the site changes
- [Webhooks](/webhooks/) to hear about each capture and whether its text changed
