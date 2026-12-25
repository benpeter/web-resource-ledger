# Outcome

- The verification page names each timestamp authority with its time, and so does
  MCP `verify_capture`.
- `/.well-known/signing-keys` has `validFrom`, `validUntil` and, for a key that
  others may have, `compromisedSince` (variable `COMPROMISED_KEYS`, unset).
- `@w-r-l/verify` 0.10.0 fails a file signed with such a key, unless a checked
  timestamp is from before. The check is `signingKey`.
- Docs: "What the timestamp check covers" on the verification page, with the
  certificates in the package and the minimum version; the key rotation runbook.

Red tests: 7094e4b9. Green: 24b14590.

## Checked

- The page in Chrome at 760 and 500 pixels, with the data of a staging capture that
  has both timestamps.
- The command against a local server with a marked key and a real file: exit code 1
  when the mark is before the timestamps, 0 when it is after.

## Surprises

- `archivedAt` means the opposite of what its name says. See decisions.md.
- Browsers and Cloudflare keep a verification page for a day, so a page somebody
  opened shortly before the release shows one authority until then.

## Backlog changes

None.
