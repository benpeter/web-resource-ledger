# Outcome

- Landing page: a card with a real record, and "What do you need to prove?" with five links.
- New docs page `/use-cases/online-shop/`. `/use-cases/marketplace-evidence/` has the table of
  marketplaces, what to do when a site refuses WRL, and what platforms and the police ask for.
- `test/find-your-page-sync.test.js` checks that the picture has a size and stays under 60 KB,
  that the guides the block links exist, and that both pages have the police portal's limits
  with their source.

## Checked

- The police portal's file rules, at the source on 2026-12-25.
- What platforms ask for, at Corsearch's page.
- Landing page, both guides: 1280 and 390 pixels wide, no page wider than the window.

## Surprises

- Four other docs pages are still wider than a phone: `/legal-evidence/`, `/security/dpa/`,
  `/security/whitepaper/` and `/api-reference/`. In the first three it is a long table, which
  this change doesn't touch.

## Backlog changes

`docs/backlog.md` is frozen; no change there.
