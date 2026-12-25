# Outcome

A capture says which server sent the page: IP address, certificate, protocol, the redirects and
the version of the browser. All of it is from the browser's page load and is signed.

- `src/page-load.js` (new): `watchPageLoad` collects the facts, `certificateFacts` reads the
  certificate, `pageLoadRows` writes the sentences.
- `src/answer-within.js` (new): the time limit for a call to the browser, moved out of
  `src/capture.js`.
- `captureSettings.pageLoad` and `captureSettings.browserVersion`, for pages and for files the
  browser received.
- The verification page, the dashboard and MCP `get_capture` and `verify_capture` show the
  sentences. `openapi.yaml` and the docs describe the fields.

No migration. The redirect chain also brings back the 301 that phase 0342 took out of the headers
file.

## How it was checked

- Seven sites with a local Chromium (bundesgerichtshof.de, bundesverfassungsgericht.de, github.com
  over http, wikipedia.org, example.com, webresourceledger.com, sparkasse.de): each gave the
  steps, IP address, protocol and the whole certificate with its fingerprint.
- Time added per page there: 0 to 4 ms to start watching and 1 to 4 ms to read the record.
- Integration tests with Chrome 126 from a Worker: a redirect, a page that goes on by itself, and an
  https server with a certificate made for the run, whose fingerprint has to match.
- Screenshots of the verification page and the dashboard at 390 and 1280 px.

## Not checked here

The full unit suite and the rest of the capture tests with a real browser. CI runs them on the pull
request.

What Cloudflare's own browser reports. Two questions for a staging capture of
`https://www.bundesgerichtshof.de/`:

1. Does `captureSettings.pageLoad.tls` have `names` and `fingerprint`? Without them the DevTools
   command doesn't work there, and the capture has the shorter data.
2. Is `pageLoad.server.ip` one of the addresses DNS gives for the host? If Cloudflare sends its browsers
   through a proxy, this is the proxy's address, and then the field has to go.

## Backlog changes

None here. The coordinator keeps the backlog in `benpeter/wrl-backlog`. Two items for it: these
sentences in the certification PDF, and in the report of `@w-r-l/verify`.
