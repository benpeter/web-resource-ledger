# Decisions

## A line on both bills

Two ways to move an amount were tried in Stripe's test mode.

- **A negative line on this bill and an item for the next one.** This is built. The customer reads
  "Moved to the next bill: less than EUR 5.00" on one and "From the bill for December 2026" on the
  other, and both add up.
- **The customer's balance at Stripe.** Fewer steps, but Stripe applies the balance when it
  finalizes, and the bill only says "Applied balance". Nobody can tell from it what the amount is
  for.

The bill at EUR 0.00 gets its number and is paid, without a charge. The email "A new invoice" of WRL
went out for those too, so it now skips a bill of EUR 0.00.

## The count comes from the meters

A draft doesn't show usage that was reported after Stripe made it (phase 0376), and it never does
until it is finalized. Reading the amount from the draft would move too little, and the rest would
be charged alone. So the job asks Stripe's meters for the month of the bill, compares with
`usage_counters`, and works out the amount with WRL's prices. This one comparison answers two
questions: has all usage arrived, and does Stripe count what WRL counts. When the two differ, the
bill isn't moved and isn't closed. The email says so.

## Stopping halfway

Stripe forgets an idempotency key after a day, and the job runs once a day. So the state of the
bill says how far it got: the negative line carries `wrl: moved`, and the item for the next bill
the id of the bill it came from. The negative line comes first. If the job stops after it, the
amount is on no bill until the next run. The other order could charge it twice.

## A bill of EUR 0.00 is "paid"

Stripe sends `invoice.paid` for it, and WRL took that as the sign that an account is in order again.
An account with an unpaid bill would have been let in by the next bill without usage. The handler
leaves out bills of EUR 0.00 now.

## One failure doesn't hide the others

If Stripe refuses a step for one bill, that bill is in the email with the error, and the rest is as
usual. Only when the list of drafts can't be read does the job stop and try again at the next full
hour, until 23:00 UTC. Then the short email comes.

A bill of a customer without a WRL account is left out. The Stripe account can have other business in
it, and Stripe makes the drafts of a deleted customer uncollectible by itself.

## "Turn on automatic collection"

"Finalize" alone would not be enough: with `auto_advance: false` Stripe charges nobody, and it
doesn't try a failed card again. The switch in the menu does both. On a test clock the bill was
finalized and paid within ten minutes.
