# Outcome

Somebody whose capture fails now sees what to do next, and WRL can sign the page they saved
themselves.

- `src/records.js`: `webpage`, `pageUrl`, `seenAt` and the statement for it.
- `src/ui/ui-records.js`: "Your files", with fields for the address and the time.
  `#/records?page=<address>` opens the form filled in.
- `src/ui/ui-submit.js`, `src/ui/ui-detail.js`: the offer under the address box, in the list and
  on the page of a failed capture, which has its address again.
- `GET /v1/captures/{id}/status`: `url`, `createdAt` and `failedAt` for the owner.
- MCP `create_file_record`: `page_url` and `seen_at`.
- `@w-r-l/verify` 0.10.0. It is published by the tag `verify/v0.10.0` after the merge. Older
  versions check the new records too, but start with "Verified" and call the kind "webpage".

## Checked

A local Worker and Chromium, at 1280 and 390 px: from the note for x.com and from a failed
capture to the form, a record with DigiCert's timestamp, the download, and
`@w-r-l/verify` on it with all five checks passed.

The unit, sync and verifier tests, `lint:api`, `build:docs`, and the two integration tests of
file records with a real browser and DigiCert.

## Surprises

- The legal report printed the statement as "covered by the signature" even when the
  signature was wrong.
- The empty URL line came from the status endpoint, which never sent the address.

- All tests in `test/records.test.js` shared one account's limit of 100 requests a minute. The
  new ones used it up, and the last two failed with 429. Each test has a key of its own now.

## Backlog changes

`docs/backlog.md` is frozen; no change there. New for the private tracker: the extension's
"Save what I see" (own-browser report, step 2), after the owner's decision.
