# Prompt

Phase 0285 let a capture, a schedule or a site turn on qualified (eIDAS)
timestamps while the account setting is off. The Billing page showed its
Qualified Timestamps section only with the account setting on, and without
numbers, because `GET /v1/account/usage` returned none. Someone could be charged
for timestamps they saw nowhere but on the Stripe invoice.
