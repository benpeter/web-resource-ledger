# Decisions

## What a site costs the daily check

Read from the code, with the production numbers of 2026-12-25 (no site was set up yet,
no account had a payment method, 419 captures in all).

| Per site and check | How much |
|---|---|
| Requests | The sitemap, and up to 50 child sitemaps. A Shopify shop has 6 to 8 |
| D1 | 4 statements when nothing is new. Two of them read every capture of the host: 1,000 captures are 2,000 rows |
| Captures | New and changed pages, up to `maxCapturesPerCheck`, on the account's quota |

100 sites with 1,000 captures each read 6 million rows a month in their daily checks,
which costs less than a cent. The captures cost the account, as for 10 sites.

The cron runs once a minute and took 5 sites a tick, which is 7,200 checks a day.
100 daily checks of one account kept it busy for 20 minutes, and a check somebody asked
for waited behind them. So a tick now takes up to 5 checks somebody asked for and 5
daily ones. 100 sites are fine with that.

A tick stops starting checks after 30 seconds. They run one after another, because two
sites of an account must not both count on the last captures of its quota. A tick that
takes over a minute works on the same sites as the next one.

`GET /v1/sites` asked D1 twice for each site that is set up. Now it is one round trip
for all of them.

## Why a payment method

It is the line between the free plan and the rest everywhere else. Without one, 200
captures a month are not enough for more than 10 sites anyway.

## Which dates are a stamp

More than half of the pages of **one sitemap file** have the same date, at least 5
pages, and the date is later than the last capture of one of them.

The first version also took 10 pages with the same second, wherever they were. That
is wrong for a sitemap with dates from git: a commit that edits 12 of 60 pages gives
them one date, and WRL would have captured these edits over 12 days. Shopify puts its
products into a file of their own, so the file tells the two apart. Tried on real
sitemaps on 2026-12-25, as if all pages had been captured the day before:

| Sitemap | Pages | Captures a day before | Same date | A day now |
|---|---|---|---|---|
| Shopify's demo shop | 38 | 23 | 23 | 1 |
| allbirds.com | 2,187 | 100 | 329 | 11, and 345 pages with dates of their own |
| colourpop.com | 1,267 | 100 | 1,145 | 39, and 50 |
| deathwishcoffee.com | 1,001 | 100 | 225 | 8, and 3 |
| docs.webresourceledger.com, wordpress.org/news, woocommerce.com, aem.live, docusaurus.io | 37 to 5,000 | 0 to 32 | 0 | as before |

"Before" stops at 100 because one check captures no more by default.

What gets slower: when more than half of a sitemap file really changed at once, their
captures take a month. The dashboard and the docs say so and point to the hook.

## Whose turn it is

A thirtieth of the pages a day, those tried longest ago first. By the last try and not
by the last capture: otherwise a page that keeps failing has the oldest capture every
day, and on a site with 30 pages or fewer no other page would get a turn.

`stampedAt` in the last check keeps a site to one share in 20 hours, also when a hook
asks for a check after every deploy. 20 and not 24, because a daily check can run a
little early or late. It is in the stored result of the check, so there is no migration.

## Never captured

Named, not counted as "need attention": "36 pages in the sitemap, 2 captured, 34 not
captured". Nothing is wrong with these pages, and the button "Needs attention" lists
pages whose capture failed. "Not captured" has its own button.

## Names

One rule for schedules, crawls, keys and webhooks, as for cases: 1 to 128 characters on
one line. The old pattern also protected the output, so every place that shows a name
was checked: the dashboard sets text, the emails escape, JSON is JSON. Only the logs
relied on it, and there `nameForLog` replaces everything outside the old characters.

## The key that can only read

The dashboard has to know before somebody tries. `GET /v1/account/usage` now names the
scopes of the key that asks (`keyScopes`), and the sign-in keeps them next to the key.
If that request fails, the dashboard offers everything, as before, and the API refuses.
The Crawls page asked for an estimate of nothing to find this out; that request is gone.
