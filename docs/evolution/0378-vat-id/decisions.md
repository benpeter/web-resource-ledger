# Decisions

## The full address, and for everyone

With `tax_id_collection` alone, Stripe's form asks for the country and nothing else, so the bill would
have a VAT ID and no address. `billing_address_collection: required` asks for street, postal code and
city. Private customers have to fill it in too. Stripe can't ask only those who tick "I'm purchasing
as a business".

`customer_update` saves the name and the address to the customer. Without it Stripe refuses a VAT ID
for a customer that exists already, and WRL makes the customer before the form opens.

## The note is a setting, not code

The first version had the sentence in `src/billing.js`. WRL is open source, and the bills of anyone who
hosts it with their own Stripe account would have said that they are a small business in Germany. It is
`INVOICE_FOOTER` in `wrangler.toml` now, and without it a bill has no note. The day the owner is no
small business any more, he changes that one line.

Stripe has a default footer in its dashboard, but not in its API, so `stripe-setup.mjs` can't set or
check it. WRL puts the note on each draft when Stripe makes it. The daily job does the same for a draft
without one: those from before this release, and any whose webhook got lost.

## No rule for other EU countries

A company in another EU country owes the VAT itself, and its bill needs another sentence and the VAT
IDs of both sides. The owner has no VAT ID on the account yet. So the bill waits as a draft like every
other, and the daily email says that it needs a look with the tax adviser. A company that gives no VAT
ID, and one from outside the EU, get no such line.

## The seller's number is not on the draft

Stripe adds the default tax number of the account when it finalizes a bill. A draft has none even when
the setting is right, so looking at the draft alone would have warned about every bill over EUR 250.
The job asks for the account's setting before it says that the number is missing.

## The list of subprocessors

It said what Stripe gets: customer identifier, payment methods, invoices and usage. Name, billing
address and VAT ID are new, so they are in the list now. The DPA, the terms and the times for which
records are kept are as they were.
