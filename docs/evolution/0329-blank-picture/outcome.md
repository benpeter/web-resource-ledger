# Outcome

## What changed

- `src/capture.js`: a popup is held at its place while the window grows, a page the popup cut
  off gets its whole height, and both are undone before the HTML is read.
- `src/blank-stretches.js` (new): finds the parts of a screenshot in one colour where the page
  has text. Such a capture is `partial` and has `render.screenshotBlank`.
- `src/consent-wall.js`: after a banner was answered WRL waits up to 4 seconds until it is
  gone.
- The verification page, the dashboard, the MCP server, the PDF certificate and the case
  report say which part is blank.
- Docs: limits, verification, SWGDE page, API reference, internals and the list of log events.

## Measured on 107 live pages (local Chromium, from Germany)

| | Before | After |
|---|---|---|
| Pages longer than the window that got only the usual window | 45 | 16 |
| Pages with a blank stretch where they have text | 4 | 2 |
| False alarms of the new check | - | 0 |
| Time for the screenshot, middle of all pages | 1.3 s | 1.4 s |

Brooklinen and Everlane are fixed. Vercel and Rothy's have sections as high as the window,
so they keep the usual window, and their captures now say which part is blank. The pictures of
17 other pages have empty space of 300 px or more with at most 77 characters in it, and
none of them is marked. booking.com, the 108th page, was reloading during the measurement and
gave no result. The pages are
mostly front pages of news sites, shops and software companies.

## Surprises

- Allbirds doesn't show its cookie banner to visitors from Germany. The four seconds in which
  the banner stays open were found in the settings Consentmo sends to the page, and a test
  page with the same delay stands in for it. Only staging can confirm it on allbirds.com.
- The Chrome of the integration tests starts a picture again from the top at 8,192 device
  pixels when the window is not as high as the page. Cloudflare's browser doesn't.

## Backlog changes

None.
