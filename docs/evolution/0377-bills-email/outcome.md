# Outcome

Built 2026-12-26 on `feat/bills-email`, on top of `fix/bill-counts`. Tests first (60294c3a, 21
failed), then the job. No migration.

- **`src/bills.js`:** every day from 06:00 UTC, moves amounts under EUR 5, closes bills of EUR 0.00
  and mails the operator what is left. Runs at each full hour until it worked, so the first email
  comes at the next full hour after the deploy (between 06:00 and 23:00 UTC).
- **Billing page and API:** say how much of the amount is from earlier bills. "Less than EUR 5.00 is
  not charged. It moves to the next bill."
- **Docs:** `site/content/billing.md` has the words on the bills, OPERATIONS.md how to send them.
- **Two things a bill of EUR 0.00 did:** it emailed the customer, and it brought back an account
  whose other bill wasn't paid. Both are gone.

One of the first tests was wrong: it set an account to `blocked` directly, which the code only does
after a grace period, so it failed for another reason. It uses the grace period now, and fails when
the rule is taken out.

## Checked with Stripe's test clock

WRL's own code (reporter, job, usage route) against the test account.

| Month | Captures | What happened |
|---|---|---|
| December, `in_1UqsexJQK0cymoiEIQJ5qG8f` | 250, 5 of them in the last hour | EUR 2.50 moved to the next bill, this one ended at EUR 0.00 without a charge. The run an hour later sent no request |
| January, `in_1Uqsi3JQK0cymoiEPIznmI53` | 270 | Email "1 to send, EUR 6.00". With automatic collection turned on, Stripe finalized it and charged EUR 6.00: 3.50 and "From the bill for December 2026" 2.50 |
| February, `in_1UqslcJQK0cymoiEYImmX4Yw` | 250, cancelled for the end of the month | Started at EUR 0.00 from earlier bills. Stays a draft, email "1 to send, EUR 2.50" on both days. Stripe's draft still says EUR 0.00 |

An earlier run used the identifiers of the run before, which Stripe drops as repeats for a day. The
email said "Stripe counted 0 captures, WRL 250", and nothing was moved.

## Backlog changes

`docs/backlog.md` is frozen. Nothing new for the private tracker.
