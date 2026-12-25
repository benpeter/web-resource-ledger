# Decisions

## Cancelled or not paid

Stripe says why a subscription ended in `cancellation_details.reason`. The type has three
values in the API version WRL uses (stripe-node 18.1.0): `cancellation_requested`,
`payment_failed` and `payment_disputed`. The last two block. Everything else is a cancellation,
also an event without a reason: blocking someone who cancelled is worse than 200 free captures
for someone who didn't pay.

## No new state

An account has a paid plan when `payment_method_added_at` is set. So the end of the plan clears
it, and everything that asks for it follows: the 200 free captures, the schedules and crawls
that wait, the checkout, the usage reports to Stripe. The Stripe customer stays, with its
invoices.

`endPaidPlan` is one UPDATE. Before, the handler made up to three. If the second had failed,
Stripe's next attempt could have met a customer who had subscribed again.

## The way back after an unpaid bill is to pay it

- The checkout refuses accounts in the grace period and blocked ones and names the reason. A
  new subscription would leave the old bill open.
- `invoice.paid` makes the account active. Without a payment method that is the free plan. The
  mark of the payment method used to stay, so an account that had paid its last bill would have
  had no limit and no subscription that charges for it.
- Someone who cancels with a bill open keeps the rest of the seven days to pay, with the free
  captures, and is blocked after them.
- The refusal said "Contact support to restore access". It names the Billing page now.

## The grace period is no special case in the quota any more

`checkQuota` left early in the grace period and returned no `quota`. The code that writes the
`X-Quota-*` headers reads it, so every capture in these seven days answered HTTP 500 after it
had been accepted, and file records did too. Now the account goes through the same checks as
others: no limit with a payment method, 200 without. `gracePeriodEnd` was always null in the API
for the same reason.

## Free captures of the month before

The hourly report to Stripe covers this month and the one before. An account that adds a
payment method on 3 February had its free captures of January reported on that day, and Stripe
counts them in February. With 180 of them, 180 of the 200 free ones of February were gone, up to
EUR 9. After a cancelled plan everybody who comes back would run into it. Months before the one
in which the payment method was added are left out now.

## What wasn't changed

- Captures of the last minutes of a plan are reported in the next hour. If the plan has ended by
  then, they are not billed. That was so before.
- Stripe's month ends at the time of day of the checkout, WRL's at midnight UTC. So captures of
  the first hours of a month are on the bill of the month before.
