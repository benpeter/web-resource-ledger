# Outcome

Built 2026-12-25 on `docs/billing`, on top of `feat/monthly-limit`. Tests first (f5419272, 20 failed),
then the rest. No migration.

- **Docs:** [Billing](https://docs.webresourceledger.com/billing/), in the navigation and linked
  from the price table, Limits, Support, the refund policy and the Billing page.
- **Refund policy:** says that adding a payment method starts a subscription without a basic fee,
  and how to cancel it. New effective date, 2026-12-25.
- **Headers:** `X-Quota-Used` in every answer to an accepted capture, batch or file record.
  `X-Quota-Limit` and `X-Quota-Remaining` only for accounts with a limit. Docs and `openapi.yaml`
  say the same.
- **Settings:** the question before qualified timestamps go on names the price and the estimate:
  "At this month's pace, about 6,200 captures, that is about EUR 615.00 a month."
- **Billing page:** "See your invoices" after a cancelled plan has ended, and a link to the docs page.

## For the owner

- **Bills need a person.** `handleInvoiceCreated` sets `auto_advance: false` on every draft (phase
  0107). Stripe then neither finalizes the invoice nor charges the card
  ([Stripe's table](https://docs.stripe.com/invoicing/integration/automatic-advancement-collection)).
  Somebody has to finalize each one and turn automatic collection on. No runbook says so. The new
  page says that WRL checks each bill by hand.
- **The EUR 5 isn't in the code.** The Billing page and now the docs say that smaller amounts wait
  for the next bill. Phase 0058 says that Stripe's dashboard does it. The code only shows the
  number.
- **Nobody is charged for qualified timestamps.** The checkout adds one price, for captures
  (`STRIPE_CAPTURE_PRICE_ID` in `src/billing.js`). WRL reports the timestamps to Stripe as
  `eidas_timestamps`, but no price in the subscription uses them. The page, the price table and the
  estimates name EUR 0.10. Missing: a price in Stripe on that meter, 50 free and then EUR 0.10, its
  ID as a second line in the checkout, and a decision about subscriptions that exist already. The
  monthly limit counts the timestamps, so until then it stops earlier than the bill would.

## Not checked

- The live Stripe account: its portal settings, its meters and its prices.
- A real failed payment. The tests send the events themselves.

## Backlog changes

`docs/backlog.md` is frozen; no change there. The three points above are for the private backlog.
