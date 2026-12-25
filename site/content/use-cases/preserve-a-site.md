---
layout: layouts/doc.njk
title: Preserve a Site Before It Goes Offline
description: Capture every page of a website as signed, timestamped WACZ evidence before the domain expires or the site goes down, with a verification link for each page.
---

# Preserve a website before it goes offline

A domain is about to expire, a project is ending, or a site will be taken down. You want a copy of each page, and proof of what the page showed on the day you saved it.

Each WRL capture stores a screenshot, the rendered HTML and the HTTP response headers in a WACZ bundle. WRL signs the bundle with Ed25519 and has an independent RFC 3161 authority timestamp it, so anyone can later check that the capture wasn't changed and when it was made. Every capture also has a verification page you can link to.

## Step 1: Start a crawl

A [crawl](/crawls/) starts at one address, follows the links on the site, reads its sitemap and captures each page once.

1. In the [dashboard](https://api.webresourceledger.com/ui#/crawls), open **Crawls** and choose **New crawl**.
2. Enter the address of the home page.
3. Set the page limit. The form shows how many pages the sitemap lists. Go higher than that, because a sitemap often leaves pages out.
4. Read the line about time and cost, then choose **Start crawl**.

You can close the page. WRL captures up to 10 pages a minute, so 300 pages take half an hour or more, and emails you when it is done.

If the site has other hosts, such as `blog.example.com`, choose **This website and its subdomains**.

## Step 2: Check the results

The page of the crawl lists each page with its result. Look at two groups before the site goes away:

- **Failed.** Choose **View capture** to see the reason. Some sites put a bot check in front of their pages. WRL doesn't get around those, and the capture fails with "The site showed a bot check instead of the page". Capture these pages again later, or save them another way while you still can.
- **Left out.** Pages can be missing because `robots.txt` forbids them. If it is your own site, [verify that it is yours](/site-ownership/) and start the crawl with **Ignore robots.txt**. If the page limit was too low, the button **Capture the other pages** takes the rest.

A crawl finds the pages that something links to. If you know of others, for example a landing page from a campaign, start a second crawl with **Only the pages I list**.

Open a few captures and compare the screenshots with the site.

## Step 3: Keep the links and the files

Choose **Download pages (CSV)** on the page of the crawl. The file has each address with its title, its result, the time, the bundle hash and the link to its verification page.

A verification page needs no account, so you can put the links in a report or in a message to whoever needs the copy. The WACZ bundle opens in [ReplayWeb.page](https://replayweb.page), which shows the captured HTML without stylesheets and images, and the [`@w-r-l/verify`](/verification/) CLI checks a bundle offline.

To pass on the whole site with one link, choose **Signed list**. It opens a page with all captures, and with the pages that failed or were left out. Anyone can open it, and it checks that nothing in the [list](/crawls/#the-signed-list) and no capture was changed. The ZIP file on that page is the list to keep.

If you want to add notes, or download all bundles together, put the captures into a [case](/cases/). Click **Add all captures to a case** on the page of the crawl and enter a name for a new case. A case holds up to 500 captures and file records. On its page you can:

- [share the case](/cases/#share-a-case): one link opens a page that lists all captures
- [make a report](/cases/#make-a-report): a signed list of the pages with their hashes
- [download the bundles](/cases/#download-the-bundles), so you have the copy even without WRL

## How much it costs

The free tier covers 200 captures and 10 GB of storage a month. A page can take several megabytes, so larger sites may need a payment method; then captures cost €0.05 each, with lower rates at volume. See [Limits & Quotas](/limits/).

## Use it together with the Wayback Machine

The [Wayback Machine](https://web.archive.org) is free and public, and its "Save Page Now" form adds a page to the archive anyone can browse. WRL captures stay private to your account until you share a link, and each one is signed and timestamped. If the site matters to the public, saving it in both places costs little.

## With the API

One request starts the same crawl:

```bash
curl -X POST https://api.webresourceledger.com/v1/crawls \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com/", "maxPages": 300}'
```

If you have the addresses already, send them as a list. This reads a sitemap of up to 200 pages into `urls.txt` and captures them:

```bash
curl -s -X POST https://api.webresourceledger.com/v1/sitemap \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com/sitemap.xml"}' | jq -r '.urls[]' > urls.txt

jq -R . urls.txt | jq -s '{urls: ., scope: "list"}' |
curl -s -X POST https://api.webresourceledger.com/v1/crawls \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d @-
```

[Crawl a Website](/crawls/) describes the other settings and how to read the results.
