# Prompt

A company can't use a bill without its name, address and VAT ID. The owner decided on 2026-12-26:
"asking business customers for the VAT ID: fine, the rest i would rather skip". From the brief for
builder N, second round, PR 3:

- Checkout asks for the VAT ID (`tax_id_collection`), with the name and address saved to the
  customer, in the embedded form and in the hosted one. Later the customer changes it in Stripe's
  portal.
- The invoice shows company, address and VAT ID. Check it on a finalized test invoice (the PDF).
- Two sentences in the docs: how a company gives its VAT ID, at the start and later.
- The DPA, the terms and any promise on how long records are kept: don't touch them.

Added the same day, after the owner said that he is a small business (Kleinunternehmer, § 19 UStG):

- A short sentence on every invoice, in English and German, that the sale is exempt for that reason
  (§ 34a Nr. 5 UStDV).
- No automatic rule for customers in other EU countries, whose bills need something else (§ 14a
  Abs. 1 UStG). The daily email says on such a bill that it needs a look with the tax adviser. The
  same for a bill over EUR 250 without the seller's tax number (§ 34a Nr. 2, § 33 UStDV).
- The docs say in one sentence that prices are final and no VAT is added. No other page may say
  something else.
