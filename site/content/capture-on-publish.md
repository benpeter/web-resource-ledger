---
layout: layouts/doc.njk
title: Capture on Publish
description: Have WRL capture the pages of your website when you publish or deploy, through a publish hook URL, a daily sitemap check or the API.
---

# Capture on Publish

If you own a website, WRL can keep a signed record of it: each page captured when it is published or updated, so you can show what it said on a given day. You set up a [site](/sites/) once; after that, three things start captures:

- **The publish hook**: a secret URL your deploy platform, CMS or workflow calls after a change.
- **The daily check**: once a day WRL reads your sitemap and captures the pages it has no capture of yet, and the pages whose last-modified date is later than their latest capture. A daily check runs once the site's last check is 24 hours old, so the first one runs within a few minutes of turning it on, unless the site was checked in the last 24 hours. It captures up to `maxCapturesPerCheck` pages.
- **The API or MCP**: `POST /v1/sites/{host}/check` or the `check_site` tool, for scripts and agents.

Each capture counts against your quota like any other and is signed and verifiable the same way.

## What the daily check misses

The daily check goes by the sitemap. A page that is on record already is captured again only when its `<lastmod>` is later than its latest capture. When a page changes and the sitemap keeps the old date, or has no dates, the daily check finds nothing to do and the record has a gap. Open your sitemap and look at the dates: if the home page changed last week and its date is from spring, you need one of these as well.

- Call the publish hook with the addresses of the pages you changed.
- Capture the whole site again on a [schedule](/schedules/), for example once a month. On the site's page in the dashboard, **Capture all pages on a schedule** opens the form filled in. It shows how many captures a month that makes and what they cost before you save it.

WRL doesn't capture all pages again by itself, because each capture counts and can cost money.

## Set up a site

In the dashboard, open Sites and choose Add a site: enter the address, and WRL reads the sitemap, shows how many pages it lists and what capturing them costs, then captures them in the background and turns on the daily check. When every page is captured already, it offers Turn on the daily check instead. That starts no first run, but the first daily check runs within a few minutes and captures the pages whose `<lastmod>` is later than their latest capture. When the sitemap of a name like `example.com` can't be read, it offers `www.example.com`, since some sites serve their sitemap only there. For a site that is set up already, it says how (daily check, hook, cap per check) and links to the site's page instead of offering a first run. A site's Settings page holds the fields below, the publish hook (create, copy, replace, turn off) and a Check the sitemap now button.

With the API:

```bash
curl -X PUT https://api.webresourceledger.com/v1/sites/example.com \
  -H "Authorization: Bearer $WRL_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"dailyCheck": true}'
```

| Field | Default | Description |
|---|---|---|
| `sitemapUrl` | `https://{host}/sitemap.xml` | Your sitemap. Must be on the same host |
| `dailyCheck` | `false` | Check the sitemap once a day |
| `maxCapturesPerCheck` | `100` | The most captures one check starts, 1 to 1,000 |
| `hookDelaySeconds` | `60` | How long pages named in a hook call wait before WRL captures them, 0 to 600 |
| `qualifiedTimestamp` | `null` | Whether the captures of checks and hook calls get a [qualified (eIDAS) timestamp](/legal-evidence/#turn-on-qualified-timestamps): `true` for always, `false` for never, `null` to follow your account setting |

Send only the fields you want to change. `GET /v1/sites/example.com` shows the settings with the result of the last check; `DELETE /v1/sites/example.com` removes them and the hook, and keeps the captures. An account can set up 10 sites, or 100 with a payment method. The dashboard's Sites page and `GET /v1/sites` say how many are in use. A check itself is free, whatever the size of the sitemap. The captures it starts count like any other.

To record all pages once at the start with the API, ask for a check with `POST /v1/sites/{host}/check` and the body `{"maxCaptures": 300}` (up to 1,000), or capture them with the [batch API](/batch/). `maxCaptures` applies to that one check; later checks go back to `maxCapturesPerCheck`. Add a site in the dashboard does the same. When its first run can't take every page (more than 1,000, or more than your free captures), it says so: the daily check it turns on captures the other pages, up to `maxCapturesPerCheck` each time. When the captures of such a first run are done, an email says how many pages were captured and how many failed (**First run of a site** on the [Notifications](/notifications/) page).

## Create the publish hook

```bash
curl -X POST https://api.webresourceledger.com/v1/sites/example.com/hook \
  -H "Authorization: Bearer $WRL_API_KEY"
```

```json
{
  "host": "example.com",
  "hookUrl": "https://api.webresourceledger.com/v1/hooks/site/wrlh_3q8Zk0N2pY7vJm5xQe1RtUw9sLb4hGd6aCf2KiEo8Tn",
  "note": "This URL is shown once. ..."
}
```

WRL shows the URL once and keeps only a hash of it. Store it where your platform keeps secrets. Calling the endpoint again creates a new URL and the old one stops working; `DELETE /v1/sites/example.com/hook` removes it.

The hook takes no API key: the URL is the secret. Deploy platforms and CMSes can post to a URL, but most can't send a custom `Authorization` header, so this works with all of them.

## Call it without URLs: a check

Most deploy notifications describe the deploy, not the pages. Post a body without a list of URLs (or nothing) and WRL runs a check:

```bash
curl -X POST "$WRL_HOOK_URL"
```

```json
{ "site": "example.com", "mode": "check", "status": "queued" }
```

A check reads your sitemap (up to 5,000 URLs from up to 50 child sitemaps), keeps the URLs on your host, and captures the pages your account has no capture of yet, then the pages whose `<lastmod>` is later than their latest capture, most recently changed first, up to `maxCapturesPerCheck`. New pages go by the length of their address: the home page first, then `/about` and `/pricing`, long blog addresses last. With a small limit you get the main pages of the site. A check starts within about a minute of the call. A site gets at most one check every 5 minutes, so a call that comes sooner after the last check waits until then: ten deploys in a row cost one or two checks, and the next check covers the calls in between.

A [webhook](/webhooks/#site-check-complete) for `site.check_complete` tells you the result of each check.

A check finds an edited page only through its `<lastmod>`. A date without a time counts from the start of that day in UTC, so a check misses an edit made on a day when the page already has a capture, until `<lastmod>` moves to a later day. When your sitemap has no `<lastmod>`, or gives all pages the same one, name the edited pages in the call instead. `GET /v1/sites/{host}` shows what the last check found under `settings.lastCheck`: `newPages`, `changedPages`, `withLastmod` (pages with a date), and `stampedPages` and `allStamped` for the sitemaps described next.

### When many pages have the same date

Some sitemaps give most of their pages one `<lastmod>`: the time of the last build, or in a [Shopify shop](/shopify/) the current time for each product. Such a date doesn't say which page changed. WRL captures these pages in turn, a thirtieth of them a day, the ones captured longest ago first. So each of them is captured about once a month. New pages and pages with a date of their own are captured with the next check, as always.

For 300 such pages that is 10 captures a day, about 300 a month, or €5.00 after the 200 free ones. Capturing all of them every day would be 9,000 captures.

WRL treats a date as such a stamp when more than half of the pages in one sitemap file have it, and at least 5 pages. After a real change to that many pages at once, name them in a hook call, or [capture them in a batch](/batch/). To have all pages more often than once a month, use a [schedule](/schedules/).

## Call it with URLs

```bash
curl -X POST "$WRL_HOOK_URL" \
  -H "Content-Type: application/json" \
  -d '{"urls": ["https://example.com/pricing", "/terms"]}'
```

The body can be `{"urls": [...]}`, `{"urlList": [...]}` (the field name IndexNow uses), or plain text with one URL per line. Paths are read relative to your site. A call can name up to 100 URLs, all on the site's host. WRL reads a plain-text body as a list of URLs when at least one line starts with `/`, `http://` or `https://`. It captures the pages on those lines and lists the other lines under `rejected`. Any other text, such as `status: done`, names no pages and asks for a check. An empty list, `{"urls": []}`, starts nothing.

The field is `urls`, also for one page. A body with only `url` gets a `400` that says so.

```json
{
  "site": "example.com",
  "mode": "urls",
  "accepted": 1,
  "captures": [{ "url": "https://example.com/pricing", "id": "cap_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6" }],
  "skipped": [{ "url": "https://example.com/terms", "reason": "captured less than 2 minutes ago" }],
  "rejected": [],
  "leftOut": []
}
```

- `skipped`: a capture of the page is pending or was made in the last 2 minutes.
- `rejected`: not an address, not on the site, or refused by the checks every capture goes through. `reason` says which. The other pages of the call are captured.
- `leftOut`: a quota is used up or your account can't capture. `reason` says which: the month's captures or the storage are used up, or the account is blocked for non-payment or set for deletion.

Pages named in a hook call wait `hookDelaySeconds` (60 by default) before WRL captures them, because a deploy notification often arrives while the CDN still serves the old page. Captures through `POST /v1/sites/{host}/check` start right away.

## Answers

| Status | Meaning |
|---|---|
| `200` | Nothing to start: the list is empty, the pages were captured less than 2 minutes ago, or a quota is used up |
| `202` | Captures started, or a check asked for |
| `400` | WRL can't use any of the addresses (`rejected` has the reasons), more than 100 URLs, or `url` instead of `urls` |
| `404` | Unknown hook: it was never created, or it was replaced or removed |
| `405` | A `GET`. Link previews and crawlers that open the URL start nothing |
| `413` | The body is larger than 256 KB |
| `429` | More than 60 calls in an hour for this site |

## Cost and pace

Every capture counts against your quota like a capture made by hand; a check itself costs nothing. On the free tier, a check or call that finds more pages than the month's quota covers captures what fits and lists the rest in `leftOut`. Captures that a site starts are queued at your account's capture rate (10 a minute by default), so 300 pages take about half an hour.

## If the URL leaks

Someone who has the hook URL can start captures of pages on your site, on your account, within the limits above. They can't capture other sites or read anything. Replace the URL with `POST /v1/sites/{host}/hook` and update your platform.

## From an API key or an agent

`POST /v1/sites/{host}/check` takes the same bodies as the hook, with an API key with the `capture` scope. Without URLs it also takes `maxCaptures` (1 to 1,000), the most pages the next check captures; the answer repeats it. With or without URLs it takes `qualifiedTimestamp`, which wins over the site's setting for these captures or for the next check. The hook ignores `maxCaptures` and `qualifiedTimestamp`, so a leaked hook URL can't raise what a check costs. The MCP tool `check_site` does the same for AI agents, without `maxCaptures`; see [MCP](/mcp/#check-site).

## Related

- [Sites and Page History](/sites/): what is on record for each page
- [Capture on Deploy with GitHub Actions](/github-actions/), [Netlify, Vercel and Cloudflare Pages](/hosting-platforms/), [Capture WordPress Pages on Publish](/wordpress/), [Capture a Shopify Shop](/shopify/) and [Capture on Publish from a Headless CMS](/headless-cms/): step-by-step setups
- [Webhooks](/webhooks/): hear about each capture and whether the page's text changed
- [Schedules](/schedules/): capture pages on a timetable instead
- [Crawl a Website](/crawls/): capture a site once by following its links, also without a sitemap
- [Change Notifications](/change-notifications/): get an email when the text of a page changed
