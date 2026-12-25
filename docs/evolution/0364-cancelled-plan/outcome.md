# Outcome

Built 2026-12-25 on `fix/cancelled-plan`, on top of `feat/second-picture-popup`. Tests first,
then the fix. Migration 0047, two columns in `tenants`: `plan_ends_at`, and `monthly_limit_cents`
for the next phase.

- Someone who cancels is on the free plan when the paid one ends, and can subscribe again with
  the same Stripe customer. Captures of the month count against the 200.
- Someone whose subscription ends because a bill isn't paid is blocked. Paying it brings the
  free plan back.
- The Billing page, `GET /v1/account/usage` (`planEndsAt`) and MCP `get_usage` say when a
  cancelled plan ends.
- Captures and file records in the seven days after a failed payment answered HTTP 500. They
  work, and the API and the page name the end of these days.
- An account that adds a payment method no longer has the free captures of the month before on
  its bill.
- The buttons in the emails about the free limit, invoices and failed payments open the Billing
  page.

## Needed outside the code

- The webhook endpoints in Stripe (test and live) have to send `customer.subscription.updated`.
  Without it the page can't say when the plan ends. Everything else works.
- Accounts that were blocked by the old code stay blocked until somebody corrects their row.

## Accounts blocked by cancelling

Read-only, all candidates:

```sql
SELECT id, stripe_customer_id, grace_period_end, updated_at,
       ABS(julianday(updated_at) - julianday(grace_period_end)) * 86400 < 5 AS likely_cancelled
FROM tenants
WHERE billing_status = 'blocked' AND payment_method_added_at IS NOT NULL
ORDER BY updated_at;
```

The old code set `grace_period_end` to the moment of the cancellation. After a failed payment it
is seven days after the failure. `likely_cancelled` is only a hint, because later changes to the
row move `updated_at`. Stripe knows: the ended subscription of the customer has
`cancellation_details.reason`, and `GET /v1/invoices?customer=...&status=open` lists open bills.

- `cancellation_requested` and no open bill: `billing_status = 'active'`, `grace_period_end` and
  `payment_method_added_at` NULL. The account is on the free plan then.
- `payment_failed` or `payment_disputed`, subscription ended: only `payment_method_added_at`
  NULL. The account stays blocked, and gets the free plan when the bill is paid. With the mark
  still there it would have no limit after that, and no subscription.

## Not checked

A cancellation in Stripe's test mode from start to end. The events in the tests are written by
hand from Stripe's types.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private backlog: Stripe's month starts at
the time of day of the checkout, WRL's at midnight UTC. `billing_cycle_anchor_config` takes
`hour`, `minute` and `second`, so new subscriptions could start at midnight.
