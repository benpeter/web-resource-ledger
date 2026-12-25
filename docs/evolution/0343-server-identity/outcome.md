# Outcome

A capture has the addresses WRL's browser went through, with the status of each answer, and the
version of the browser. Both are signed. It does not say which server answered.

- `src/page-load.js` (new): `watchPageLoad` collects the steps, `pageLoadRows` writes the sentences.
- `src/answer-within.js` (new): the time limit for a call to the browser, moved out of
  `src/capture.js`. `src/page-response.js` uses it too.
- `captureSettings.pageLoad` and `captureSettings.browserVersion`, for pages and for files the
  browser received. The verification page, the dashboard and MCP `get_capture` and `verify_capture`
  show them.
- "What a record can't show" and the SWGDE table say that the server isn't recorded.

No migration. The steps also bring back the 301 that phase 0342 took out of the headers file.

## What went wrong on the way

The first version was built and checked with a local Chromium, which hands out the IP address and the
certificate. Its outcome named two questions for staging. The answers took out more than half of
the code. Asking staging before building would have been cheaper.

## How it was checked

- Unit tests for the steps, the sentences and the signed record.
- With Chrome 126 from a Worker: a redirect, a page that goes on by itself, and an http address in
  `.dev`, which Chromium takes to https by itself.
- The staging records of eight addresses showed what the browser gives there: steps and version are
  right in all of them, except for the 307 of github.com.

The full unit suite and the rest of the capture tests run in CI.

## To look at on staging

`http://github.com/` must have `{"url": "http://github.com/", "status": null}` as its first step, and the
verification page must say "The browser itself went from http://github.com/ to https".

## Backlog changes

None here. The coordinator keeps the backlog in `benpeter/wrl-backlog`. Two items for it: these
sentences in the certification form, and in the report of `@w-r-l/verify`.
