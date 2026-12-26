# Decisions

What Stripe does was tried in its test mode with test clocks, in the pinned version
`2025-04-30.basil`. The invoices are named in the outcome.

## The meters

`count` adds 1 for each report, whatever number it carries. A meter's formula can't be changed, and
an event name belongs to one active meter, so there are two new meters with `sum` and the event
names `captures` and `eidas_timestamps`. The reporter sends what it sent before.

A price can't change its meter either. There are two new prices with the same tiers, and the lookup
keys moved to them. The old prices are archived. Stripe refuses a checkout with an archived price,
which is better than a subscription on a meter that counts nothing.

`stripe-setup.mjs` does all that. It is not in the repository, because it runs once per account.

## The ids in wrangler.toml

`test/billing-docs-sync.test.js` wants four different ids there and refuses the two old ones. In
production the lines are filled in after the script ran in the live account. Until then the test
fails, so that the branch can't be merged with ids that don't count.

## The last hour of a month

The report at midnight carries the usage of the last hour. With the time of the sending Stripe put
it on the next bill. Now it carries the last second of its month. Stripe takes times of up to 35
days ago.

A draft doesn't show such a late report, also not after hours or after a change to the draft.
Stripe adds it when the bill is finalized: a draft with 200 captures had 230 afterwards. That
matters for everything that reads a draft (phase 0377).

After midnight, Stripe can end a cancelled plan before the report runs, and WRL left out accounts
without a paid plan. So the last hour of a customer who left was lost. Now the month before is
reported to the end when a part of it was reported already. Stripe adds late usage to the last bill
too.

## What the Billing page shows

`GET /v1/invoices/upcoming` is gone in this version. Stripe answered 400 with "This API method has
been deprecated", the reporter logged `meter.invoice_cache_fail` as a warning, for each account with
new captures and every hour, and the page showed WRL's own number with "(estimated)".

`POST /v1/invoices/create_preview` works, but its number is behind: 20 seconds after two reports it
had one of them. The reporter asks right after it reports, so an account that captures once a month
would have kept EUR 0.00 on the page for the whole month. WRL knows the usage to the second and has
the same tiers. What it doesn't know is what else is on the bill. So it saves only that from
Stripe's answer, and the page shows WRL's usage plus that. The number counts in the month in
which it was read, because after that it was on another bill.

## Existing subscriptions

The two in the test account keep their old price and their start at the time of day of the
checkout. The live account has none. The setup script stops there if it finds one.
