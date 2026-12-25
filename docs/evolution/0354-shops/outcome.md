# Outcome

Built 2026-12-25 on `docs/shops`, on top of `feat/more-sites`. No migration.

- New page `/shopify/`: the daily check with what it captures and costs, a Flow workflow
  for price changes, a webhook for new products on the Basic plan, and which price a
  capture shows.
- `/wordpress/` has a second must-use file for WooCommerce prices.
- An empty address in a hook call captures nothing. Test first, then the fix.

## Not checked

The Flow workflow in a real shop: there is no shop with the Grow plan to try it in. The
names are from Shopify's documentation, and the page says so.

## Backlog changes

None.
