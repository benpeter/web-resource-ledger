# Outcome

Files up to 25 MB are captured, fetched by WRL or received by its browser, and the Worker
needs less memory for them than it did for 10 MB.

- `src/stored-zip.js` (new): a ZIP without compression as a list of byte arrays.
- `src/warc.js`, `src/wacz.js`: `buildWarc()` returns `warcParts`, `buildWacz()` returns
  `waczParts`. `sha256()` takes one array or a list.
- `src/capture.js`: `MAX_FETCH_MB` is the one place for the limit, also in the error text.
  `readFileInPage()` reads slices. The bundle goes to R2 through a `FixedLengthStream`.
- Docs: `limits.md`, `terms-history.md`, `openapi.yaml`, `INTERNALS.md`, and two events of
  the file path that `coralogix-events.md` did not have.

Tests: `test/stored-zip.test.js`, among them one that the bundle holds the file itself and
not a copy. In `test/fetch-capture.test.js` a file of 25 MB without an announced size, and
one byte more. In real Chromium a PDF and an image of 24 MB that only the browser gets,
compared byte for byte.

A bundle with a 24 MB PDF and a timestamp of a real authority was read with `unzip`,
Python's `zipfile`, macOS and bsdtar, and passes all five checks of `@w-r-l/verify`.

## Surprises

- The path through the browser was the worse one. A PDF went through it as one text.
- Chromium keeps no response body of more than about 10 MB for the inspector. With the old
  limit nobody met that. WRL now asks the page for the file again in that case, as it
  already did for PDFs.
- Cloudflare's browser sends 32 MiB in one message at most, which the staging check of
  phase 0308 found. A file of 24 MB is more than that as text. WRL reads it in slices then,
  too. Local Chromium has no such limit, so a unit test covers it with a made-up answer.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private tracker:

- Item 16 (capture audit): finding 5 is done.
- New, if someone asks for more than 25 MB: stream the file into R2 and build the bundle
  from there.
