---
layout: layouts/doc.njk
title: Keep a Record of Your Own Website
description: Capture each page of your website when you publish it, signed and timestamped, so you can show later what a page said on a given day.
---

# Keep a record of your own website

A customer says the price was lower when they ordered. A regulator asks which risk warning was on a product page in March. A reader claims an article said something else last week. Each time the question is what one page of your site said on one day, and the page has changed since.

Your CMS history or your git log may have the answer, but both are inside your own systems, where your own people can change them. A WRL capture is made from outside. WRL loads the public page in a browser on its servers, signs what it recorded and has an independent authority timestamp it. Anyone you send the verification link to can check the capture without an account.

This page shows how to record your site once and then capture pages again as you publish them.

## What you get

WRL groups your captures by site and by page. For each page it counts the captures and the versions. A version is a run of captures that show the same text. You also get the time of the page's first capture, of its last capture and of the last change of its text. Each capture has its own verification page (`https://api.webresourceledger.com/v1/verify/{id}`), a signed WACZ bundle and two forms for US federal courts.

In the dashboard, **Sites** shows a site's pages as a tree by URL path, with a state for each page, so you can see which pages are on record and which need a look. [Sites and Page History](/sites/) explains the states and how WRL decides that a text changed.

All of these times are capture times. WRL doesn't know what a page showed between two captures, so the captures should happen when you publish.

## Set it up

You need a sitemap that lists your pages, because a site check doesn't follow links. If you have none, let WRL [crawl your website every week](/schedules/#crawl-a-website) instead.

In the [dashboard](https://api.webresourceledger.com/ui#/sites), open **Sites** and choose **Add a site**. Enter your website's address. WRL reads the sitemap, tells you how many pages it lists and what capturing them costs, then captures them in the background and turns on the daily check. That covers steps 1 and 2. The site's **Settings** page creates the publish hook of step 3.

The steps below do the same with the API. They need an API key with the `capture` scope (see [Authentication](/authentication/)).

### 1. Set up the site

```bash
curl -X PUT https://api.webresourceledger.com/v1/sites/example.com \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"dailyCheck": true}'
```

WRL expects the sitemap at `https://example.com/sitemap.xml`. If yours is somewhere else on the host, send its address as `sitemapUrl`. A site is one host, so `www.example.com` and `example.com` are two sites. Use the host your pages are served from.

With `dailyCheck` on, the first check runs within a few minutes of this call and captures up to 100 pages (`maxCapturesPerCheck`).

### 2. Record all pages once

```bash
curl -X POST https://api.webresourceledger.com/v1/sites/example.com/check \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"maxCaptures": 300}'
```

```json
{ "site": "example.com", "mode": "check", "status": "queued", "maxCaptures": 300 }
```

The check starts within about a minute. If the first daily check from step 1 has run by then, it starts 5 minutes after that check and captures the pages it left. It reads the sitemap and captures the pages your account has no capture of yet. `maxCaptures` is the most pages this one check captures, 1,000 at most: set it to the number of pages in your sitemap. Without it the check captures up to `maxCapturesPerCheck` pages (100 by default), and the daily check records the next 100 each day. WRL makes the captures at your account's rate limit, 10 a minute by default, so 300 pages take about half an hour.

`GET /v1/sites/example.com` shows what the check did under `settings.lastCheck`: how many pages it read from the sitemap, how many were new, how many captures it started and which pages it left out.

Then open a few screenshots. If your site shows WRL a bot check or a cookie wall instead of the page, you want to know now and not on the day someone asks.

### 3. Keep it current

With `dailyCheck` on, WRL reads the sitemap once a day and captures the pages that are new, and the pages whose last-modified date in the sitemap is later than their latest capture. That needs nothing more from you: a new page, or an edited one your sitemap dates, is on record within a day.

To capture pages minutes after you publish them, and edited pages when your sitemap has no dates, create the site's publish hook. It is a secret URL that your deploy pipeline or your CMS calls:

```bash
curl -X POST https://api.webresourceledger.com/v1/sites/example.com/hook \
  -H "Authorization: Bearer YOUR_API_KEY"
```

A call that names pages captures them a minute later. A call without page URLs asks for a check. [Capture on Publish](/capture-on-publish/) describes both. The guides for [GitHub Actions](/github-actions/) and [WordPress](/wordpress/) show how to send the pages that changed.

Some changes come without a publish, such as a plugin update or a colleague's edit in the database. For the few pages where that would matter, such as the terms and the pricing page, add a [schedule](/schedules/) that captures them every day. Turn on [change notifications](/change-notifications/) for it if you want an email about these changes.

### 4. When someone asks

Under **Sites**, open the site and select the page: its history lists the versions with the times they were first and last seen. Enter the day in **What did this page say on**, and a time in UTC if you know it. WRL names the last capture by the end of that day (or by that time) and the first one after it, and says whether both show the same text. Send their verification links. **Download history (CSV)** gives the full list with a verification link per capture, for a lawyer or an auditor.

With the API:

```bash
curl "https://api.webresourceledger.com/v1/sites/example.com/history?url=https%3A%2F%2Fexample.com%2Fpricing&at=2026-03-16" \
  -H "Authorization: Bearer YOUR_API_KEY"
```

[Page history](/sites/#page-history) explains the answer.

## How much it costs

Each capture counts like any other. 200 a month are free, and with a payment method further captures cost €0.05 each, less at volume (see [Limits & Quotas](/limits/)). A check itself costs nothing. What you pay depends on how often you publish.

Take a site of 300 pages with 40 page changes a month. Recording all pages once is 300 captures: 200 are free and 100 cost €5. After that, capture on publish makes about 40 captures a month, which the free tier covers. Capturing all 300 pages every day would be 9,000 captures a month, or €440.

A check never starts more captures than the site's `maxCapturesPerCheck`, unless the call that asks for it sets `maxCaptures` for that one check. That takes an API key or the dashboard; the publish hook ignores `maxCaptures`. On the free tier a check captures as many pages as the month's quota covers and lists the rest as left out.

## What it doesn't do

- WRL captures public pages. Anything behind a sign-in is out of reach.
- The daily check doesn't follow links. A page that is neither in the sitemap nor named in a hook call, a schedule or a crawl is not recorded.
- Your own bot protection can block WRL, and the capture then fails with a message such as "The site showed a Cloudflare bot check instead of the page". WRL doesn't get around bot checks. Its browser runs on Cloudflare's Browser Run service, and Cloudflare always classes that service's requests as bot traffic. The requests have headers a firewall rule can match (`cf-brapi-devtools`, `Signature-agent`), but those headers name the service and not WRL, so a rule that lets them in lets in other Browser Run customers too. If your site is on Cloudflare, the allow rule Cloudflare documents goes by bot detection ID and needs an Enterprise plan.
- WRL's browser is usually in the United States and sometimes in another country, and WRL doesn't choose the place. Each capture says where it ran. A page that differs by country is recorded as a visitor there sees it.
- A capture shows the page at one moment. WRL can't tell you what the page showed between two captures.
- WRL is not a record system under SEC Rule 17a-4(f), and it keeps captures for as long as your account exists (see [Data Retention](/security/data-retention/)). Firms under that rule keep their archive as the system of record. [Website records for SEC and FINRA rules](/use-cases/sec-finra-website-records/) explains where captures fit next to it.
- Capturing thousands of pages every day is the job archiving vendors are built for. See [WRL and PageFreezer](/compare/pagefreezer/).

## Related

- [Sites and Page History](/sites/): states, versions and the text rule
- [Capture on Publish](/capture-on-publish/): the hook, checks and their limits
- [Website records for SEC and FINRA rules](/use-cases/sec-finra-website-records/)
- [Legal Evidence](/legal-evidence/): how WRL captures map to the Federal Rules of Evidence and to eIDAS
- [WRL and the Wayback Machine](/compare/wayback-machine/)
