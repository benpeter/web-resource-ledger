# Outcome

- `src/certificate.js`: both forms, the signature block, Attachment A, words that are longer
  than a line are cut instead of running off the paper.
- `src/capture-notes.js`: what a capture shows and what it doesn't, in sentences.
- `GET /v1/captures/{id}/certificate?form=requester|qualified-person`, 400 for another value,
  `wacz.sha256` in `GET /v1/captures/{id}`.
- Dashboard: both forms in the downloads of a capture. MCP `get_certificate`: both links, the
  notes and both hashes.
- "Manifest hash" and the SHA-256 of the file on the verification page and in the case report.
- "Full-page" is gone from the terms, the content policy and the API description.

The usual form fits on three pages, with the signature on the first. A long address pushes the
signature block to a second page as a whole, and its heading names the capture.

## Surprises

- The old certificate made the signer an officer of WRL while `docs/legal-evidence` said that
  the customer's side signs.
- `landing/public/terms.html` lacks the sentences on file records that `TERMS.md` has had
  since phase 0296, and names another effective date. Not changed here.

## Backlog changes

`docs/backlog.md` is frozen; no change there.
