# Outcome

`@w-r-l/verify` 0.8.0 checks case reports and, with `--captures`, the bundles they
list. The docs have a page on cases.

- `packages/verify/lib/verify.js`: reads the case from the signed `record.json`,
  and files WRL did not sign fail. `lib/case-bundles.js`: `--captures`.
  `lib/key-resolver.js`: WRL's key ID. `lib/format.js`, `lib/format-legal.js`: the
  words for a case report.
- `src/case-report.js`, `src/case-export.js`: the READMEs and the PDF name the
  command for all bundles, and no longer say that an added file goes unnoticed.
- `site/content/cases.md`, and sections in `verification.md`, `legal-evidence.md`,
  `use-cases/preserve-a-site.md`, the Page Vault page and the ProofSnap note.
- Landing page: the card on journalism and research, the OSINT question (page and
  structured data), a sentence under the prices, a line in `llms.txt`.

## Checked

- The package's own tests: 321 pass, 26 of them new.
- 0.7.0 and 0.8.0 side by side on ten captures (among them one from production,
  changed ones, a ZIP bomb and garbage) and two file records, with two key sources
  and four formats: 96 outputs. 12 differ, all in one sentence of the legal report
  on files that failed. The version number and the key ID were left out of the
  comparison. For the production capture 0.8.0 shows `ab487612`, WRL's ID, and
  0.7.0 showed `20070458`.
- The commands of the guide against `wrangler dev`: make a case, add captures by
  time and host, make a report (PDF from the local browser, timestamp from
  DigiCert), download the bundles, check both with `--captures`. Capturing into the
  case was not run there, because the local server can't look up host names. That
  part has tests in `test/capture-case.test.js`.
- A report and two bundles signed with different keys: all pass.
- The internal links and anchors of the changed docs pages exist.

## Publishing

The coordinator publishes after the merge: an annotated tag `verify/v0.8.0` on the
merge commit starts `publish-verify.yml`. Until then `--captures` in the READMEs
answers "Unknown flag".

## Backlog changes

None in `docs/backlog.md`, which is frozen. For `benpeter/wrl-backlog`:

- Four docs pages scroll sideways at 390 px because of wide tables and a long URL:
  verification, legal evidence, preserve a site and MCP. They did so before.
