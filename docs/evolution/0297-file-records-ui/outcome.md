# Outcome

The dashboard has a view "Chat exports" for sessions and API keys. It hashes the
files in the browser, has WRL sign and timestamp the hashes, and gives the user
one ZIP with the files and the signature. Under the form are the account's
records, each with its signature files and a delete button.

## What was built

- `src/ui/ui-records.js`: the view, SHA-256 and CRC-32 of the files, a ZIP
  writer that works with parts, the list.
- Route `#/records`, nav link after "Sites", styles.
- `src/ui/ui-auth.js`: no wait banner for a used-up quota.

## Checks

- **Nothing of the files leaves the browser.** `test/integration/records-ui.test.js`
  runs the view in a real browser and records every request with headers and
  body. Creating a record sends one `POST /v1/records` with the hashes, sizes,
  types, the app and the note, and one `GET /v1/records`. The names and the
  content are in none of them, also not as Base64 or hex. To see that the test
  can fail, the view was changed three times: a `fetch` with a file, a
  `sendBeacon` with a file and a file name in a header. Each made it fail.
- The same test downloads the ZIP and checks it with `verifyWacz`, with a
  timestamp from the real DigiCert service.
- End to end on a local Worker, with the Studio browser and the command line
  verifier of phase 0295: a record of two files with a DigiCert and a Sectigo
  timestamp passes all 5 checks. With one byte changed, "File integrity" fails
  and the exit code is 1. The signature files alone pass with `--without-files`
  and fail without it. A record rebuilt with `zip -0` from the signature files
  and the originals passes.
- 500 MB file in Chrome on a Mac: 5.5 seconds from the click to "Record
  created", the longest gap between two frames was 0.27 seconds. The verifier
  checks the 524 MB ZIP in 0.3 seconds.
- 390 and 1280 pixels wide without sideways scrolling, every step by keyboard,
  focus on "Record created", on the field in error and on "Cancel".
- Full unit suite: 2822 tests, the 19 failures that main has here without DNS,
  and no new one.

## Surprises

- The first end-to-end check failed: the verifier could not find the key. A
  record didn't put its signing key on the published list. Fixed in phase 0296,
  where the code is.
- With `sendBeacon`, the first attempt to make the browser test fail didn't. The
  browser refuses beacons over 64 KB, and the test file had 500 KB.

## Not tested

- A phone. The spec expects that hashing 500 MB can run out of memory there. The
  view then says that the browser could not read the file.
- Safari and Firefox.

## Backlog changes

None in `docs/backlog.md`, which is frozen. For the private tracker: the
verifier works out the key id for `/.well-known/signing-key` (one key) as the
first four bytes of the key, and WRL's key ids are a SHA-256. So this second
address never matches when the list of keys doesn't have the key
(`keyIdFromBase64` in `packages/verify/lib/key-resolver.js`).
