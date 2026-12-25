# Prompt

The tester who pays for WRL asked when the bill comes and what happens when his card fails, and
found no page that says it. The refund policy said "There are no subscriptions", and the payment
form said "Subscribe". From the brief for builder N, PR 3:

- A docs page "Billing", linked from the price table, Limits and the Billing page: when the bill
  comes, that amounts under EUR 5 wait for the next one, what happens when a card fails (days, what
  stops, that nothing is deleted), how to cancel and what stays, where invoices are. All from the
  code, each sentence checked there.
- Refund policy: "There are no subscriptions" and "There is nothing to cancel" aren't so. Say what
  is.
- `X-Quota-*` headers: the docs promise them for every answer, paid accounts don't get them.
  `X-Quota-Used` for everybody, the others only where there is a limit, and the docs say the same.
- Turning on qualified timestamps for the whole account names the price in the question: 50 a month
  are free, then EUR 0.10 each, and the estimate at the pace of this month.
- VAT, company name and tax details on invoices are decisions of the owner. Write nothing about
  them.
- The checkout has no price for qualified timestamps. Don't build it, say in the report what is
  missing.
