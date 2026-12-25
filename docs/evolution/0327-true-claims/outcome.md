# Outcome

- `src/ui/ui-tos.js`, the public pages, `GET /health`, the `Link` header and `openapi.yaml`
  link one text of the terms. `landing/public/terms.html` and `content-policy.html` have the
  text of `TERMS.md` and `CONTENT-POLICY.md` word for word.
- `test/ui-links-sync.test.js` checks each link without a host, to the landing site and to the
  docs in `src/`, the wording of the two pages, and the date an account accepts.
- `src/offline-check.js`: how to check without WRL, in the README of a case report, of a
  download of bundles and of a crawl's list.
- Docs, landing page, `llms.txt` and the legal report of `@w-r-l/verify`: corrected as the
  changelog lists. The text of the legal report reaches people with the next version of the
  package.

## Checked

- The links in `src/` were requested on production: the two of the terms dialog were the only
  ones that failed.
- One capture from production, `@w-r-l/verify` 0.9.0 installed, network blocked with
  `sandbox-exec`: all five checks pass with `--key-file`, exit code 0. With `--origin` it stops
  with exit code 2. The JSON of the key's address is not accepted as a key file, so the texts
  say to copy the value.
- The SHA-256 of the HTML a capture lets you download is the `digest` in its index.
- SWGDE 21-F-001 version 1.1 was read in full.

## Surprises

- The page people were asked to agree to was older than the terms: it lacked what the terms
  say on file records.

## Backlog changes

`docs/backlog.md` is frozen; no change there.
