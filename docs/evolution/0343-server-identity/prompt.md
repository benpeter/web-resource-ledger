# Prompt

From the coordinator's brief "what the server really answered" (2026-12-25), after a persona test in which a court expert read WRL's files (finding 10).

## PR 2, branch feat/server-identity (0343)

"Was this really that site's server?" can't be answered from the file. SWGDE 21-F-001 recommends DNS, IP address, certificates and headers. From the browser's page load, store and sign: the IP address and port of the server, the TLS certificate (subject, issuer, valid from and to, the names, a fingerprint if the browser gives it without another request), protocol, the redirect chain (address and status of each step), and the browser's version. Check first what the browser library gives in Cloudflare's Browser Rendering (response.remoteAddress(), securityDetails(), CDP Network.responseReceived / Security); take what is there without another request to the site and leave out the rest, honestly.

- Store it in the signed part like the other render facts (see how `browserLocation` and `finalUrl` are done), so the verifier and old files keep working. The verifier in packages/verify shows it if that is a small addition; builder H works on packages/verify at the same time (cms-verify.js, verify.js, format-legal.js, version 0.10.0), so only add rows in format.js or leave it and write it down.
- The public page has a line such as "The server identified itself as www.example.com, certificate from Let's Encrypt, IP address 192.0.2.1", in plain words, with the redirects. Say that a CDN can answer for a site. API and docs too (openapi.yaml, docs/verification, docs/swgde-compliance row).
- No effect on capture time: measure it.

Both PRs need a staging deploy and a capture battery before the merge. The coordinator does both; you give the list of addresses that show it, among them the three court pages.

# Follow-up, after the staging deploy (2026-12-25)

The two questions the first version left open are answered, both with no.

## What staging gave (8 addresses)
- `captureSettings.pageLoad` has only `steps` and `protocol`. No `server`, no `tls`, for all https pages, both federal courts included. No `page_load_watch_fail` in the logs.
- `protocol` is "HTTP/1.1" everywhere, also for github.com, which speaks h2. So the browser there talks to a proxy, and the protocol is the one of that proxy. It must not be signed as a fact about the site.
- `http://github.com/` has a step with status 307. github.com never sent that: it's Chromium's own redirect because of HSTS (the response has the header `Non-Authoritative-Reason: HSTS`). "HTTP 307 from http://github.com/" is a false statement about a server.

## What to do
- Take `server`, `tls`, `protocol` and all code, tests and texts for them out (API, docs, MCP, verification page, dashboard, changelog, SWGDE table, evolution). Code that never has data in production is dead weight, and the docs would promise something nobody gets. Also the CDP session for the certificate.
- Keep the redirects with their statuses and the browser version: those work.
- A step the browser made itself says so: no status of a server, and in the text something like "the browser itself went from http to https". Decide on the smallest form in the record.
- The docs say in one sentence what a record can't show: which server or certificate answered. The page "What a WRL record can't show" is the place.
