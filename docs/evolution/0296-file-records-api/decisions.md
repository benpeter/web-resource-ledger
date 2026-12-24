# Decisions

- **`signDatapackage` has its own file and logs nothing.** Captures and records
  name the same failure differently in the logs, so it returns the error and the
  caller logs it. The pinning test builds the expected `datapackage-digest.json`
  from the manifest, the key and the tokens and compares every byte. Whole
  `buildWacz` output can't be pinned, because WARC record ids are random.
- **`requireTimestamp` stops before the qualified authority.** For a record the
  standard timestamp is asked for first, twice at most. The qualified one costs
  money, so it is not requested for a record that will not exist.
- **The app name is not logged either.** The spec allowed it. The briefing
  didn't, and the number of files and their size are enough for operations.
  Counts per app can be read from the table.
- **The timestamp fields are those of captures.** The spec's example has words
  (`"standard": "present"`), but it also says to use what captures answer at the
  time of building, and that is `timestamps: {standard, qualified}` with true or
  false. `qualified: false` alone can't tell "nobody asked" from "the authority
  did not answer", so `qualifiedTimestampStatus` says `present`, `failed` or
  `skipped`.
- **`next` in the list goes back in as `cursor`.** It is the time and the id of
  the last record, so paging goes on when that record has been deleted
  meanwhile, and two records of the same millisecond are not lost.
- **The rate limit and quota check of a capture is one function now**
  (`admitCapture` in `src/index.js`). Records need the same 80 lines with the
  same texts. The global capture limiter stays with captures: it protects the
  browsers, and a record needs none.
- **The 80 percent email stays with captures.** It is sent when a capture
  finishes. Someone who only makes records gets the email at the limit, which
  the shared check sends.
- **The body is capped at 16 KB.** The largest valid request is about 5 KB. A
  client that sends the file by mistake gets a 413 before WRL has read it.
- **Error messages never repeat the input**, not even the name of an unknown
  field, and a JSON parse error is not logged: the parser quotes the body.
- **An instance without a timestamp authority says so** ("Timestamps are not
  configured") and doesn't blame the service. The same for the signing key.
- **The DPA names the people in the files and notes** (section 4 and Annex A).
  The spec lists the data only, but a category of data needs its data subjects.
- **The terms are dated 2026-12-24**, also in the version string that new
  sign-ups accept. Existing accounts are not asked again, as the terms say.
