# Outcome

Built 2026-12-26 on `feat/vat-id`, on top of `feat/bills-email`. Tests first, in four steps: e98ebd47
(checkout, note, email, docs), 0fdb10b5 (drafts without the note), 9d6aa339 (the note as a setting),
6fdd5adb (the seller's number in the account's settings). No migration.

- **Checkout:** asks for the billing address and, after a tick, for the company name and VAT ID.
- **Bills:** company, address, VAT ID and the note about VAT in English and German.
- **Daily email:** a line on a bill for a company with a VAT ID from another EU country, and on a bill
  over EUR 250 while the seller's tax number is missing.
- **Docs:** "Prices are final" and "Get the bill for your company" on the billing page. `openapi.yaml`
  said "before VAT" about the estimate of a crawl, which is gone. OPERATIONS.md says what to do about
  the two new lines.

## Checked with Stripe's test mode

- Stripe's form in the browser, filled in for a French company: name, address and VAT ID are on the
  customer afterwards. That was the hosted form. For the embedded one of the dashboard, Stripe took the
  same parameters, but nobody filled it in.
- `in_1UqswwJQK0cymoiEglqdQinR`, January, EUR 256.00: the email had both lines. With a tax number on
  the draft the second line was gone the next day. Finalized and paid, and the PDF has the company, its
  address, `FR VAT FR40303265045`, the seller's number and both sentences.
- `in_1UqsyuJQK0cymoiEfrrsEeZ0`, February: held without a note, as a draft from before this release. The
  daily job put it on. Taken off again, the webhook handler put it on.

Not checked: a tax number set as the account's default. Stripe allows that only in its dashboard. That
it is added at the end and missing on the draft is from Stripe's API description.

## After the merge

The live Stripe account has no address for the seller (`business_profile.support_address` is null), the
test account has a made-up one. A German bill needs the full name and address (§ 34a UStDV), so
`INVOICE_FOOTER` starts with them now, and `test/billing-docs-sync.test.js` compares them with the
certificate's.

## Surprises

The first clock run signed its webhook with a function that only Workers have, so the handler refused
it, the bill was not held, and Stripe finalized it alone. The run has a replacement for it now.

## Backlog changes

`docs/backlog.md` is frozen. Nothing new for the private tracker.
