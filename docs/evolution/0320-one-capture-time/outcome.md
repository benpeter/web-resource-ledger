# Outcome

One capture, one time: 14:23 in the page history, the comparison, the list to
compare with, the CSV files, the change email, MCP and the API, as on the
verification page and the certificate. The page of a capture has "Captured" and
"Requested".

## What changed

- `src/db.js`: the queries for sites, pages, changes and page histories return the
  time a capture was made. No migration. A test with 100,000 captures gave the same
  query plan and the same run time.
- `src/sites.js`: `completedAt` in page histories; the date question, "first seen"
  and "last seen" go by it.
- `src/index.js`: `completedAt` of both captures in a comparison.
- `src/ui/ui-sites.js`, `ui-diff.js`, `ui-detail.js`, `src/change-emails.js`,
  `src/mcp.js`: show it.
- `openapi.yaml` and the docs pages on sites, terms, relaunches and MCP.

The capture list and the cases already showed the right time.

## Tests

`test/capture-time.test.js` has a capture requested at 14:18 and made at 14:23 and
checks the API, MCP, the email and the dashboard functions with it. It also has a
request that finished before an earlier one. The older site tests set only the time
of the request; they set both now.

## For existing users of the API

Values of `firstSeenAt`, `lastSeenAt`, `firstCaptureAt`, `lastCaptureAt`,
`lastChangeAt` and `at` move by the time the capture took, a minute or so. A stored
`nextBefore` from before the change still works.

## Backlog changes

`docs/backlog.md` is frozen; no change there.
