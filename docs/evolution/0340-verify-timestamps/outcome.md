# Outcome

`@w-r-l/verify` 0.10.0 checks a timestamp completely, and calls one qualified only
when it is. The Worker stores a timestamp only when it answers the request.

- `packages/verify/lib/cms-verify.js`: content, certificate identifier, purpose,
  signatures up to an authority, validity at the time of the stamp.
  `loadQualifiedRoots()` and the certificate of the Sectigo service.
- `packages/verify/lib/verify.js`: `timeConfirmed`, `warnings`,
  `qualifiedTimestampChain`, `requireTimestamp`, and the time of a stamp next to
  the time WRL signed.
- `format.js`, `format-legal.js`, `cli.js`: the first line of a file without a
  timestamp, `--require-timestamp`, the names of the authorities, and the legal
  presumption only for a timestamp that passed.
- `src/rfc3161.js`: nonce and signed hash.

Red tests: 7e2adbb3 (package), 0ba21c7f (Worker). Green: d3b502e0, 72bb88ff.

## Checked

- 23 untouched files from WRL: production captures of March, October, November and
  December 2026, staging captures, three with a qualified timestamp, a file record,
  the list of a crawl and a case report. All pass, as with 0.9.0, and OpenSSL
  accepts each of their 26 timestamps. None is from April to September: those
  captures belong to other people.
- The 12 altered files of the persona test. Three that 0.9.0 passed now fail, and
  OpenSSL refuses the same timestamps.
- A new timestamp from each authority through `requestTimestamp()` and then through
  the package.

## Surprises

- The brief had the changed time. That anybody could make a "DigiCert" certificate
  that the tool trusted was found by the test the brief asked for.
- Asked for fingerprint and extensions in one call, OpenSSL 4.1.1 printed wrong
  fingerprints here. Hash the DER with `shasum`.

## Backlog changes

None. The deferred certificate check of the Worker was in the whitepaper already;
its text there now says what is and what is not checked.
