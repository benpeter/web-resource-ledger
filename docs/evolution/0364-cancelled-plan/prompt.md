# Prompt

A tester who pays for WRL cancelled his plan on 2026-12-25 and read in the code what would
happen on 1 January: the account is blocked, and nobody can subscribe again. From the brief
for builder N, PR 1:

- After an orderly cancellation: the free plan, `paymentMethodAddedAt` no longer in the way, a
  new checkout works with the same Stripe customer. A subscription that ends because a bill
  wasn't paid still blocks (Stripe tells the two apart in `cancellation_details.reason`), and
  the way back is to pay.
- Captures already made this month count against the 200. Schedules that don't fit stop the way
  they do for free accounts today.
- Billing page: "The paid plan ends on 1 January. After that you have 200 free captures a
  month." when Stripe says `cancel_at_period_end` or `cancel_at`
  (`customer.subscription.updated`). The API says it too, in an additive field.
- Accounts that are blocked today because of a cancellation: write down how to find them with a
  read-only query and what would put them right. Don't change data.
- Only Stripe's test mode, only with stubs in tests.
