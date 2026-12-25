# Outcome

You can find a capture on the Captures page by a part of its address, by state and by day,
and come back to the same place in the list.

## What changed

- `src/db.js`, `src/index.js`, `src/mcp.js`: the filter `url_contains`.
- `src/rate-limits.js`: the group `list`, 30 a minute.
- `src/ui/ui-submit.js`: the filters, one function that loads rows for the first page and
  for "Load more", and the kept lists. `src/ui/ui-shell.js` keeps the list before it shows
  the next page. `src/ui/ui-detail.js`: the link "Back to captures".
- `src/ui/ui-auth.js`: a view can say itself what happens after a 429 (`own429`).
- `src/ui/ui-sites.js`: the intro and the box "Find a website".
- Docs: "Find a capture" in `sites.md`, `limits.md`, `mcp.md`, `openapi.yaml`, README.

## Surprises

- "Load more" did not only stop after a 429. After any error the function returned without
  a word and the button stayed on "Loading...".
- The first rows had the same fault: an error left an empty page without a message.
- A capture made since the last request moves the rows, so "Load more" showed one twice.

## Commits

- Tests first: 184e0a8f
- Code: 8e71f2a5

## Verified

- `test/find-captures.test.js` (12 tests: the filter, other accounts, the query plan, the
  rate limit, MCP) and `test/ui-find-captures.test.js` (24 tests).
- The real Worker under `wrangler dev` with 686 captures in Chromium at 390 and 1280 px:
  search, buttons, dates, Back, reload, the way back to row 320, the wait after 30
  requests, and no connection. Nothing is wider than the window.
- Not tested: a deployed Worker with D1, Safari and Firefox, a screen reader.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private tracker:

- The badge "Changed" never shows in the list of captures, because `GET /v1/captures`
  does not return the change summary.
- The list on a phone starts below the form. On a small screen the form could fold.
