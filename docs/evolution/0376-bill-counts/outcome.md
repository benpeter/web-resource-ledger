# Outcome

Built 2026-12-26 on `fix/bill-counts`, from `origin/main` (2134d660). Tests first (e3ea98b7, 7
failed), then the fix. No migration.

- **Checkout:** a second line for qualified timestamps, and Stripe's month starts on the 1st at
  midnight UTC.
- **Reports:** the last hour of a month carries a time inside that month, also for a customer whose
  plan ends with it.
- **Billing page and API:** the amount is what WRL counted plus what Stripe has on the next bill
  besides that.
- **Docs:** the sentence that a bill can differ by the captures of a few hours is gone, because it
  isn't so any more.

## Checked with Stripe's test clock

WRL's own reporter (`src/meter-reporter.js`) against the test account, on a clock from December 10
to February 1. 230 captures and 60 timestamps in December, 30 and 10 of them in the last hour and
reported after midnight, 7 captures and 1 timestamp in January.

| Bill | Captures | Timestamps | Amount |
|---|---|---|---|
| December, `in_1UqsMfJQK0cymoiEr3xCJOfO` | 230 (30 paid, EUR 1.50) | 60 (10 paid, EUR 1.00) | EUR 2.50 |
| January, `in_1UqsOaJQK0cymoiE2NOtPhMm` | 7 | 1 | EUR 0.00 |

A cancelled subscription, on another clock: 240 captures, then 10 reported a minute after the end.
The last bill `in_1UqsHOJQK0cymoiEpI0j3HVh` had 250 when it was finalized.

## Before the merge

In production: `node stripe-setup.mjs --live`, and its two lines into `[vars]` of `wrangler.toml`.
Until then a test fails on purpose. On staging a checkout fails until this is deployed, because
the old test prices are archived.

## Backlog changes

`docs/backlog.md` is frozen. benpeter/wrl-backlog 132 stays open until the live account is set up.
