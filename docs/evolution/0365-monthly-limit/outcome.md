# Outcome

Built 2026-12-25 on `feat/monthly-limit`, on top of `fix/cancelled-plan`. Tests first (a0b9de85, 56
failed for the missing behaviour), then the feature. The column `tenants.monthly_limit_cents` is in
migration 0047, which phase 0364 added.

- **Billing page:** the section Monthly Limit with the field "Stop at EUR ... a month", a bar with
  what is used, and a notice when the limit is reached. Accounts without a payment method don't see
  it. When a card is there and no limit is set, the section says what a limit does.
- **Captures:** single captures, batches, file records, crawls and the MCP tools are refused with
  `429` (MCP: a tool error) and the amounts. A crawl that runs waits, a schedule skips the run, a
  site check and a publish hook list the pages under `leftOut`.
- **Schedules:** `POST` and `PATCH` answer `409` with the cost when all schedules together would
  cost more than the limit in 30 days. MCP `create_schedule` and `update_schedule` say the same.
- **Emails:** at 80% and at the first refused capture, once a month for each amount.
- **API:** `billing.monthlyLimit` in `GET /v1/account/usage`, `monthlyLimit` in schedule
  estimates, `monthlyLimit` in `GET` and `PATCH /v1/account/settings` for a signed-in session,
  `quota.resource` `cost` in a 429.
- **Docs:** [Monthly Limit](https://docs.webresourceledger.com/limits/#monthly-limit) with how
  exact it is, and the pages about crawls, schedules, notifications and MCP.

`checkQuota` already ran before every capture, so the limit adds no query. It adds one column to
the read of the account row.

## On the way

- The refusal of a capture and of a batch were the same 40 lines twice in `src/index.js`. They are
  one function now, and the emails about limits have their own file.
- The row about `tenant.settings_change` in `docs/audit-log-schema.md` named a field
  `changedFields` that the event never had.

## Not checked

- Real requests at the same moment. The tests start six at once in one Worker. In production they
  run in several, with D1 between them.
- The emails in a mail program. The tests read their text and HTML.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private backlog: Stripe is told the number of
captures once an hour, and the amount on the Billing page comes from Stripe. The limit counts in
WRL, so "Current charges" can be behind the bar of the limit by up to an hour.
