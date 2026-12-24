# Outcome

`@w-r-l/verify` 0.7.0 checks file records. Nothing in WRL makes them yet; the
API follows in 0296 and the dashboard in 0297.

- `lib/verify.js`: reads the record, checks its files, `withoutFiles`, the size
  rule. `lib/format.js` and `lib/format-legal.js`: the text for records.
  `lib/cli.js`: `--without-files`.
- `test/file-record.test.js` and `test/record-verdict.test.js`: 28 tests, red
  first.

## Checked

- The package's own tests: 288 pass.
- 0.6.0 and 0.7.0 side by side on seven synthetic archives (both formats, with
  timestamps, tampered, a missing file, garbage, a ZIP bomb) and one production
  capture, with two key sources and four output formats: 64 outputs, no
  difference apart from the version number.
- Records with DigiCert timestamps, certificate chain included: with files,
  without files, 490 MB (0.4 seconds), and 490 MB with one changed byte (fails).

## Publishing

The coordinator publishes after the merge: an annotated tag `verify/v0.7.0` on
the merge commit starts `publish-verify.yml`, which runs the tests, compares
the tag with `package.json` and publishes to npm through trusted publishing.

## Backlog changes

None in `docs/backlog.md`, which is frozen. For `benpeter/wrl-backlog`:

- The verifier shows `signedData.created` as the signing time of a capture. The
  signature doesn't cover it. The signed `mainPageDate` has the same value in
  WRL's captures and could be compared with it.
- A ZIP can have two entries with the same name. The verifier checks the last
  one, and another program may unpack the first. This applies to captures and
  records.
