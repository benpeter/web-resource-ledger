# Outcome

A capture's response headers are now the ones WRL's browser got with the page. The site gets
one request for a page and not two.

- `src/page-response.js` (new): `responseRecord` turns the browser's response into the stored
  record, `mayBeFile` says for which addresses the Worker still asks first, and
  `headersFetchedSeparately` tells an older capture.
- `headers.json` and the WARC record have `source` and `url`. `captureSettings.headersSource` is
  signed. `index.cdxj` has the page's status.
- The verification page and the certificate say for older captures that their headers are from a
  separate request.
- Comparisons between the two kinds leave the headers out (`compared: false`), in the change
  summary, the API, MCP and the dashboard.
- Text files the browser receives keep their bytes. This fault was there before and was found
  while testing.

No migration.

## How it was checked

- The integration server answers any request without a browser's user agent as Cloudflare did
  for the court pages (525, `server: cloudflare`). Before: two requests, and the 301 of a redirect in the
  headers. After: one request, status 404, `server: Apache`, both cookie values redacted, and after a
  redirect the headers of the page it ended at.
- All 88 capture tests with a real browser and the unit tests pass.
- Screenshots of the verification page and the comparison at 390 and 1280 px.

## Not checked here

What Cloudflare's own browser reports for the three court pages. The staging battery shows it.
Good addresses: the court pages of the three captures, a page with cookies, a page behind a
redirect, a PDF, JSON without a file ending, and a page that only answers a browser.

## Between this phase and the next

The 301 and `location` of a redirect were in the headers file. They are not recorded until phase
0343 adds the redirect chain, so the two should be released together.

## Backlog changes

None here. The coordinator keeps the backlog in `benpeter/wrl-backlog`.
