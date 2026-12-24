# Outcome

An account can make cases, put captures into them, write a note per capture and
capture straight into a case, over REST. MCP `capture_url` and `batch_capture`
take a `case_id`.

- `migrations/0036_cases.sql`: `cases` and `case_items`.
- `src/cases.js`: the eight routes and `checkCaptureCase`, which the capture
  routes and MCP share.
- `src/db.js`: the queries. `createCapture` takes an optional `caseId`.
- `openapi.yaml`, the docs pages on limits, batches, scopes, data retention and
  MCP, `docs/INTERNALS.md` and the list of log events.
- Tests: `test/cases.test.js` (28) and `test/capture-case.test.js` (11).

Two of the red tests were wrong and changed with the code: one expected another
message for an empty `PATCH`, one passed the second account's key as the body.

The MCP tools for cases follow in phase 0303. Until then `test/mcp-sync.test.js`
lists four operations as not covered yet. The guide page follows in 0304.

## Backlog changes

None. The parts that are left are phases 0300 to 0304, not backlog items.
