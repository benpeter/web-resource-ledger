# Prompt

Builder brief from the coordinator, 25 December 2026, after a persona test in which a court-appointed expert changed the month in a timestamp and @w-r-l/verify 0.9.0 still said Verified.

## PR 1, branch fix/verify-timestamps (0340)

Confirmed by reading packages/verify/lib/cms-verify.js on main:

- It checks the signature over the signed attributes, but never compares the `messageDigest` attribute with the hash of the content that has the time in it (RFC 5652, 5.4, 5.6 and 11.2), and not the `contentType` attribute. So an altered time passes.
- `buildChain` relies on `X509Certificate.checkIssued`, which only compares names and key identifiers. The signature of each certificate has to be checked with `cert.verify(issuer.publicKey)` as well, the issuer has to be a CA (basic constraints), and each certificate has to have been valid at the time of the stamp. Prove this gap with a test before you fix it (a certificate made in the test that names a DigiCert issuer).
- An unknown digest algorithm falls back to SHA-256 instead of failing. SignedData without signed attributes has to be handled on purpose (RFC 3161 needs them: fail).
- RFC 5816 / 3161: the ESSCertID (v2) attribute identifies the signer certificate. Check it when it is there.
- The qualified timestamp: only its hash is compared, neither signature nor certificate. Yet the output says "(eIDAS)" and the legal report grants the presumption of Article 41(2). Run the same full check on it, with the root of the qualified service in the package. Take the certificate from an authoritative source (the EU Trusted List and the provider's own page), compare fingerprints of both and write in decisions.md where you found it. Say "qualified" only when the chain ends there and the certificate says it is a qualified one (qcStatements / policy, see ETSI EN 319 422). Otherwise: "not checked" or a failure, whichever is right, and no legal presumption in the report. Which authorities are configured: see src/ and wrangler.toml.
- The time of the stamp against the signed capture time: the stamp comes seconds after it. Report a mismatch when it is before the signed time (allow a small clock difference) or far later. Decide with real data what "far" is: files that get a timestamp later on (backfill, retries) exist, find out in src/ how late that can be. A late stamp is a warning with both times, not a failure.
- A file without a timestamp says "Verified", with one row "skip". The signature doesn't record that a timestamp existed. The first line and the legal report have to say that nothing was changed since the signature and that the date rests on WRL's statement alone. Older captures without a timestamp are genuine, so this isn't a failure. Think about the exit code: scripts rely on 0 for "nothing altered"; keep 0 unless there is a strong reason, and offer `--require-timestamp` for those who want an error.
- JSON output and the library API: the same facts, documented in the package's README. Old fields keep their meaning.

Tests: files like the ones named above as fixtures in the package (make them from the package's own test fixtures or a capture of example.com, not from a customer's file), each with the expected failure; and the untouched files of several months and kinds (captures with DigiCert only, with a qualified stamp, a file record, a crawl list, a case report) still pass. For real files use staging and the public sample records in the docs. Compare your result for each with `openssl ts -verify`.

Version 0.10.0 in package.json, the package's CHANGELOG with a plain note: what older versions missed, since which version, that WRL's own timestamps are genuine and no file has to be made again, and "check important files again with 0.10.0". You don't publish; the coordinator releases by tag. Also draft (in your artifacts folder, not in the repo) a short GitHub security advisory text for the package with the affected versions.

Then the same on the other places in the repo: does the Worker (src/rfc3161.js, src/timestamp*.js) store a timestamp without checking the digest or the nonce? It gets them over http. At least the message digest and the nonce have to match before the Worker stores a stamp; a full chain check in the Worker only if it is cheap (WebCrypto; the capture must not get slower than a few milliseconds). If it isn't cheap, say so in decisions.md.

