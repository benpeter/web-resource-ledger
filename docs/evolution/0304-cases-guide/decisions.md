# Decisions

## Verifier

- **A file WRL did not sign fails the check, except in a file record.** This
  takes back "Unlisted files are a note, not a failure" from 0289. That was
  written for people who add files to an archive for good reasons. In a report ZIP
  the added file can be a second PDF, and "Verified" with a note below it is easy
  to misread. No version of `src/wacz.js` has ever written a file that the
  manifest does not list, so genuine captures still pass. File records keep the
  note, because their users are told to add files.
- **A changed file is reported before an added one.** Only one detail fits the
  check, and the change says more.
- **Folder entries pass.** Tools that repack a ZIP add them, and they have no
  content.
- **`--captures` finds bundles by hash, not by name.** People rename files. The
  name counts in one case only: a file named after a capture that has another
  bundle hash is a FAIL, because "missing" would be wrong there.
- **Each bundle is checked with its own key.** With `--origin` the tool looks up
  the key ID of each bundle. A case can have captures from before WRL changed its
  key.
- **A bundle without a known key, or with a digest the tool can't read, is a FAIL
  of that bundle, not a stop.** One foreign file in the folder would otherwise hide
  the result of the others. File names and IDs from the folder are printed without
  control characters, like everything else from an archive.
- **The report's bundles are only counted when `--captures` is missing.** The
  verdict says they were not checked and how to do it.
- **The fallback to `/.well-known/signing-key` stays.** `GET
  /.well-known/signing-keys` lists the keys WRL has archived. WRL archives a key
  with each capture, and when that write fails it logs the error and goes on, so a
  key in use can be missing from the list. The oldest captures name no key at all
  and need the fallback too. Only the ID was computed wrong: WRL's ID is the first
  8 hex characters of the SHA-256 of the key, not of the key itself. The tool
  computes the ID and does not trust the one in the answer.
- **`report` in the JSON, next to `capture` and `record`.** A program that reads
  `capture` finds nothing instead of a report that looks like a capture.
- **0.8.0, not 0.7.1.** An archive with an added file passed before and fails now.

## Texts in the ZIPs

- **`npx @w-r-l/verify@latest`.** Without `@latest`, npx can run an older version
  from its cache, which does not know `--captures`.

## Guide and website

- **Page Vault: no ZIP export of folders in the comparison.** The spec had "merged
  PDF or ZIP". Page Vault's help pages show a merged PDF, and a ZIP only when that
  PDF gets larger than 1.5 GB.
- **The pages go live after the feature.** Eleventy builds them from `main`, so
  the merge publishes them.
