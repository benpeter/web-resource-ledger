# Prompt

A crawler, API only (2026-12-24, PR 5 of the schedules and crawls spec, sections
3, 5.1.3, 6.3 and 6.4).

- `POST /v1/crawls` starts at one or more addresses, follows the links it finds
  and captures each page once, up to a page limit. Routes for the estimate, the
  list, one crawl, its pages and cancel. `crawl_id` and `changed` filters on
  `GET /v1/captures`. `openapi.yaml`. The new content policy text on both pages.
- It uses the run engine of phase 0287: pages wait in D1, the minute cron starts
  them. No second engine.
- Links come from the HTML a capture stored, not from a second request.
- robots.txt is followed. Only an account that has verified the start hosts can
  turn that off, for these hosts.
- Security first. Every address WRL finds, every redirect of robots.txt and of a
  sitemap goes through `validateUrl`. A page can't make WRL fetch or store data
  without a limit, or run a slow pattern. Another account gets 404. All limits
  hold when several consumers and ticks overlap.
- Tests first, and a crawl of a small site in real Chromium: a redirect, a rule
  in robots.txt, a 404 and a page that only the sitemap lists.
- No migration: the tables came with phase 0287.
