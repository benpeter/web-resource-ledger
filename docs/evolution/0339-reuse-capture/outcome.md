# Outcome

`POST /v1/captures` takes `reuseWithin`, and MCP `capture_url` takes `reuse_within`. Both return
your latest good capture of the page within that time, put it into the case of the call, and say
that there is no new one.

- `src/reuse.js`, `findRecentCapture` in `src/db.js`.
- No migration.

Checked with 9 tests in `test/reuse-capture.test.js`, all through the Worker's routes. Not checked
on staging.

## Backlog changes

`docs/backlog.md` is frozen; no change there. Reuse inside a batch is left out.
