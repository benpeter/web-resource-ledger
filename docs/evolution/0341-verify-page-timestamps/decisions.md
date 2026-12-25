# Decisions

## The page

- **The JSON answer had both timestamps already**, each with `genTime` and `tsa`.
  Only the page left the qualified one out. MCP `verify_capture` did too.
- **Two lines in the check "Time verification"**, because few people open
  "Cryptographic details". The details have both as well.
- **The host names the authority**, as on the page of a crawl. The name in the
  certificate would need a certificate parser in the Worker (phase 0340 has the
  cost). `npx @w-r-l/verify` prints it.
- **The page still says "qualified" without checking the signature.** WRL got the
  timestamp over HTTPS from the authority and shows its own stored copy. The docs
  now say that WRL's servers only compare the hash.
- **The certificate needs nothing from here.** Builder D's branch `fix/certificate`
  (16e46db6) reads both timestamps from the bundle and names each authority with
  its time. `src/certificate.js` was not touched.

## The list of keys

- **`archivedAt` is the start of a key, not its end.** The brief took it for the
  end. A key is archived right after it signs for the first time
  (`archiveSigningKey` is `INSERT OR IGNORE`, called after each signature). In
  production the key has `archivedAt` 2026-03-23T01:34:10.989Z, and the oldest
  capture, signed 0.8 seconds before that, was made with it. So `validFrom` is
  `archivedAt`, and `validUntil` is the `archivedAt` of the next key.
- **The key in use has `validUntil: null`**, also after going back to an older one.
- **`COMPROMISED_KEYS` is a Worker variable**, not a column: no migration, and the
  history of the repository shows who set it when. It is unset today.
- **A mistake in it makes the list answer 503.** Leaving the mark out would tell
  verifiers that the key is fine, on the one day it matters.

## The verifier

- **The earliest checked timestamp counts.** One from before `compromisedSince`
  proves that the file is older, whatever the second one says. The same moment is
  not before.
- **A time that can't be read fails the file.** So does a file without a
  timestamp, also a genuine one: from the file alone nobody can tell them apart.
- **`verified` becomes false**, and there is no option to ignore it. Who wants to
  can still check with `--key`, which asks no list.
- **WRL's own page doesn't use the mark.** It reads WRL's stored copy, which a
  stolen key doesn't change.

## Not done

- The persona report also asked to publish the fingerprint of the key where WRL
  can't change it unseen (npm, DNS, the Internet Archive). That is not in the brief.
