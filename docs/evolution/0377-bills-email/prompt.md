# Prompt

The Billing page said "Charges under €5.00 are deferred to next period", and nothing in the code did
that. WRL holds every bill as a draft until a person sends it from the Stripe dashboard, and nobody
was told when. The owner decided on 2026-12-26: "fix the code to match the website" and "create a job
that sends me a daily email with invoices that would need to be sent manually from the drafts (even
if there are none). send one once that is implemented". From the brief for builder N, second round,
PR 2:

- One job, once a day at 06:00 UTC. First it moves amounts above 0 and under EUR 5 to the next bill,
  readable for the customer and without moving one twice, also when it stops halfway. Not before all
  usage of the month has arrived. The last bill after a cancellation has no next one and stays a
  draft. Bills of EUR 0.00 need nobody.
- Then an email to `OPERATOR_REPORT_EMAIL`, every day, also when there is nothing to send. Who, which
  month, the amount, since when it waits, the link to it in the Stripe dashboard and what to press
  there. Oldest first.
- The captures and timestamps on each bill against `usage_counters`. "Stripe counted 20 captures, WRL
  230. Don't send this one before you know why." This would have caught the wrong meter of phase 0376.
- The first email goes out by itself after the deploy. When Stripe or Resend can't be reached, the
  job tries again at the next full hour. A day without an email means that something is broken.
- Staging has no `OPERATOR_REPORT_EMAIL`: it moves amounts and sends nothing.
- The Billing page, the API, the docs and OPERATIONS.md say the same.
- Prove it with a test clock: 250 captures (EUR 2.50) and 270 (EUR 3.50) come to one bill of EUR 6.00
  in the second month, the third starts at 0. And a cancellation with EUR 2.50 open.
