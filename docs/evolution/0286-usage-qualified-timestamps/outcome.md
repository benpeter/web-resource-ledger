# Outcome

`GET /v1/account/usage`, the Billing page and MCP `get_usage` show how many
qualified timestamps the account used this month, how many are free and what the
rest costs, whichever setting asked for them.

- `src/pricing.js`: `calculateEidasCharge`.
- `src/quotas.js`: `eidasCaptureCount` in `checkQuota` and `readTenantUsage`.
- `src/ui/ui-billing.js`: `billing_showsQualified` decides whether the section
  shows; the link to Stripe that stood in for the numbers is gone.
- Tests: `test/account-usage.test.js`, `test/ui-billing.test.js`, `test/mcp.test.js`.

## Backlog changes

None. "eIDAS charges in invoice cache" in `docs/backlog.md` stays: it is about
separate line items in Stripe's invoices.
