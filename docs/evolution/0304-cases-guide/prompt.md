# Prompt

Cases, part 6 of 6 (2026-12-24): the verifier, the guide and the website.

`@w-r-l/verify` 0.8.0:

- A case report gets its own words: "This case report has not been modified
  since WRL signed it."
- `--captures <folder>` checks the bundles too. For each capture in
  `record.json` it looks for the `.wacz` with the same bundle hash and verifies
  it. Output per item: pass, FAIL or missing. Exit 1 on any FAIL or missing.
- A file in the ZIP that WRL did not sign fails the check and is named, for
  captures and case reports. File records keep the note, since people add files
  to them.
- `lib/key-resolver.js`: the fallback to `/.well-known/signing-key` compared the
  first 4 bytes of the key with the key ID, but WRL's ID is a hash of the key,
  so it could never match (found by the coordinator).

Guide and website:

- `site/content/cases.md`: what a case is, making one, notes, the report and
  what it doesn't show, the link, the download, limits, API examples.
- A section on case reports in `verification.md`, a paragraph in
  `legal-evidence.md`, the use case "preserve a site", the row "Grouping" on the
  Page Vault page, a sentence on ProofSnap.
- Landing page: the card on journalism and research, the OSINT question in the
  FAQ (page and structured data), a sentence on the price.

The pages go live with the merge, so the coordinator merges this branch only
after the feature runs in production.
