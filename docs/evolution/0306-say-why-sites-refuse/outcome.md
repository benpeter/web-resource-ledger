# Outcome

Captures that a site refuses now say so, before and after the attempt.

- `src/site-note.js` (new): `siteNote(url)`, used in `src/index.js`, `src/mcp.js`
  and the capture form (`src/ui/ui-submit.js`).
- `src/capture.js`: `browserErrorReason()` and `browserUserAgent()`,
  `classifyBotCheck()` knows the block page, new messages in `categorizeError()`,
  a new log event `render.default.nav_refused`.
- `httpStatus` in the status answer and the lists. The dashboard list shows 400
  and higher as a badge, also when a capture finishes while the page is open. Two
  badges now wrap; the second one ran out of its column before.
- Docs: a section "Sites that refuse WRL or ask for a login" in `limits.md`, the
  failure reasons, `verification.md`, `mcp.md`, `openapi.yaml`, the comparison
  with Page Vault and PageFreezer, the FINRA page, the SWGDE mapping. The landing
  page and its `llms.txt` name the networks that work and those that don't.

Tests: `test/site-note.test.js`, new cases in `test/failure-reasons.test.js`,
`test/capture-retrieval.test.js`, `test/list-captures.test.js` and
`test/mcp.test.js`, and five integration tests in real Chromium: an empty 403, an
empty 503, the block page, Cloudflare's page for a server that doesn't answer, and
the user agent next to the client hints.

## Surprises

- **X looks at one header.** The same request gets HTTP 200 without
  `Signature-Agent` and 403 with it, whatever its value. Cloudflare's browser
  always sends it, so no setting of WRL's changes the answer.
- **The test browser still opens sites without https.** The integration suite runs Chrome 126,
  and Chrome stops at them since version 154. The case was reproduced with Chrome 159 in place of it: `textfiles.com`,
  `info.cern.ch`, `neverssl.com` and the page from the audit
  (`www.fp.univ-paris8.fr`) all end with the new reason after one attempt, and
  `http://example.com` is captured. The suite itself covers the rule with unit
  tests only.
- **Chrome 126 and 159 report an empty 403 differently.** The older one says that
  its error page interrupted the navigation, the newer one names a network error.
  The integration tests pass with both.
- **Nineteen unit tests fail on a network without DNS over HTTPS**, before and
  after this phase. They look up `example.com` through `cloudflare-dns.com`. They
  pass in CI.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private tracker:

- Item 16 (capture audit): findings on refusals, block pages, sites without https,
  the status in the list and the user agent are done.
- New, if someone asks: the site note in batch answers.
