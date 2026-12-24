# Outcome

An account can have WRL sign and timestamp the hashes of files it already has.
Five routes under `/v1/records`, one table, no R2 object, no new secret and no
new subprocessor. The dashboard, the docs page and the MCP tools follow in 0297
and 0298.

## What was built

- `src/sign-datapackage.js`: the signing part of `src/wacz.js`, moved as its own
  commit. Captures come out byte for byte the same.
- `src/records.js`: input check, signing with one retry, the routes for reading
  and deleting. `POST` is in `src/index.js` next to the checks it shares with
  captures.
- `migrations/0032_file_records.sql`. Account deletion removes the rows.
- `openapi.yaml`, the tables in `docs/INTERNALS.md`, the scopes, the limits, the
  terms, the content policy, the privacy policy, the DPA, the retention page and
  the subprocessor list.

## Checks

- 62 tests in `test/records.test.js`, with stubs for both timestamp authorities.
  One of them runs every route, good and bad, and looks for the note, the
  hashes, the file name and the app in all log events and console lines.
- Full unit suite: 2805 tests, the 19 failures that main has here without DNS,
  and no new one. `allows 60 keyless requests a minute per IP` failed once,
  because it started at 14:31:59.386 and the minute changed under it.
- `test/integration/records.test.js` gets a timestamp from the real DigiCert
  service, adds the file and checks the ZIP with `verifyWacz`.

## Surprises

- The first test run failed on a limit of its own: 50 requests a minute per IP.
  Each test has its own address now.
- D1 enforces foreign keys, and the legacy single key has no row in `tenants`.
  Creating a record adds that row first, as captures and schedules do.
- A record didn't put its signing key on the published list, as a capture does.
  It came up in the end-to-end check of phase 0297, where the first record on a
  fresh instance could not be checked with `--origin`. The same would happen
  after a key rotation until the next capture. Creating a record stores the key
  now, before the record.

## Before the merge

Deploys don't apply migrations. `0032_file_records.sql` has to be applied to
production and staging first, or every `POST /v1/records` answers 500 ("Could
not store the record") and account deletion fails, because it deletes from the
new table too.

## Backlog changes

None in `docs/backlog.md`, which is frozen. For the private tracker: in
`landing/public/privacy.html` the Link Rot Checker row with its retention
("Indefinitely, so shared links keep working") is in the table of legal bases
and is missing from the retention table.
