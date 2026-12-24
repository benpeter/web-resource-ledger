# Decisions

- `GET /v1/account/usage` gets a top-level `qualifiedTimestamps` (`used`, `free`,
  `amount`, `currency`) next to `captures` and `storageBytes`. It has no `limit`
  or `remaining`: past the free 50 they cost money and don't stop.
- `amount` is 0 without a payment method, because the meter reports only
  accounts that have one.
- `billing.currentCharges` includes the amount when WRL computes it. An amount
  from Stripe's upcoming invoice already did.
- The Billing page shows the section when the account setting is on or when the
  period has at least one. The "View usage details in Stripe" fallback is gone:
  the numbers are always there now.
- MCP `get_usage` gets one line, "Qualified ts:    12 (50 free)".
