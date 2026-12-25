# Prompt

A tester who pays for WRL found no way to cap the bill. He could save a schedule that runs every
two minutes and costs EUR 1,652 a month without a question. From the brief for builder N, PR 2:

- An amount per account, on the Billing page and in the API. When the month's captures and
  qualified timestamps would cost more than it, WRL stops the way it stops at the free limit: a
  single capture and a batch are refused with a clear answer, a crawl waits, a schedule goes on
  next month. Emails at 80% and 100%, like those for the free limit. Empty means no limit.
- The page suggests setting one when a card is added. It isn't forced, and nobody gets one
  without asking.
- Two requests at the same time must not pass the limit by more than the captures in flight. The
  docs say how exact it is.
- `POST /v1/schedules` and `PATCH` with a cost over the monthly limit are refused with the amount.
  Without a limit nothing changes, the answer has the estimate already.
- Only Stripe's test mode, only with stubs in tests.
