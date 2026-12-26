# Prompt

A tester who pays for WRL made 20 captures on staging, and Stripe counted 2. Both meters use the
formula `count`: Stripe adds 1 for each hourly report and ignores the number in it. The owner
decided on 2026-12-26: "fix the code to match the website". From the brief for builder N, second
round, PR 1:

- New meters with `sum` and the same event names, so the old ones have to be deactivated first. New
  prices with the same tiers on them, and the lookup keys move to them. One script outside the
  repository sets up an account, in test mode here, in the live account by the coordinator.
- The checkout has no line for qualified timestamps. Add `STRIPE_EIDAS_PRICE_ID` as a second line
  item.
- Stripe's month starts at the time of day of the checkout, WRL's at midnight UTC.
  `billing_cycle_anchor_config` takes hour, minute and second.
- The report of the last hour of a month goes out after midnight with the time of the sending, so it
  lands in the next month's bill. It should carry a time inside its month. Check what Stripe accepts
  and until when a draft still picks it up.
- `getUpcomingInvoice` calls an endpoint that Stripe refuses in the pinned version, so Stripe's own
  amount has not reached the dashboard. Fix it, and read what the code does with that error today.
- Prove it with a test clock: 230 captures and 60 timestamps in one month come to EUR 1.50 + 1.00,
  and nothing of it is in the next month.
