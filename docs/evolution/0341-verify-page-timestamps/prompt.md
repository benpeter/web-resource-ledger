# Prompt

Second part of the brief of [phase 0340](../0340-verify-timestamps/prompt.md), from the coordinator, 25 December 2026.

## PR 2, branch fix/verify-page-timestamps (0341): who confirmed the time

- The public verification page names only DigiCert, also when a qualified timestamp exists. Show both authorities with their times (JSON answer, page, certificate if it is easy there; builder D is rewriting the certificate in fix/certificate, so leave src/certificate.js alone and write down what is missing).
- The docs section on checking a file without network: `--key-file` is documented by builder D in fix/true-claims. You write what the timestamp check does and which roots are in the package (docs/verification.md, a short section), and which minimum version to use.
- The list of signing keys (/.well-known/signing-keys) has no way to say that a key must not be trusted anymore. Add `validFrom`, `validUntil` (when it was archived) from what the config has, and an optional `compromisedSince`, empty today. The verifier fails a file whose checked timestamp is after `compromisedSince`, or that has no timestamp. Only if this stays small; otherwise write down why not.
