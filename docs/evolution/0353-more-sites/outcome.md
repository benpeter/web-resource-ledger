# Outcome

Built 2026-12-25 on `feat/more-sites`, on top of `fix/crawl-pace`. Tests first, then the
code. No migration.

- An account with a payment method can set up 100 sites. `GET /v1/sites` has `used` and
  `limit`, the Sites page shows them, and the 11th site is refused before the sitemap is
  read, with the two things to do.
- A check takes new pages by the length of their address, the home page first. Pages
  with one date in a sitemap file get their turn once a month (`stampedPages`,
  `stampedAt`).
- The header of a site says how many pages are not captured.
- Names take any text on one line.
- With a key that can only read, Captures, Crawls and Sites have a sentence in the place
  of the form.

## Changed on the way

- The rule for one-date sitemaps, see decisions.
- The sentence for read-only keys was also on the Schedules page at first. API keys
  don't get there at all, so it is out again.

## Not checked

A daily check of a real Shopify shop on staging. The rule was tried on the real
sitemaps, the captures were not.

## Not done

Large shops also have collections that a nightly job dates again, a few hundred at
different seconds. They still count as changed, up to `maxCapturesPerCheck` a day. The
Shopify page (0354) says how to keep that down.

## Backlog changes

None.
