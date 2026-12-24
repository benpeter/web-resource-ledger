# Outcome

Screenshots show the sections that a page draws only in the window, and a page that is
too heavy or hangs gives a partial capture instead of none.

- `takePageScreenshot()` in `src/capture.js` sets the window, takes the screenshot of
  the whole page and falls back to the part in the window.
- The renderer reads the HTML right after the first screenshot and keeps both when the
  page hangs later.
- `render.windowHeight` and `render.screenshotFallback`, signed as part of
  `captureQuality`. Shown on the verification page, in the dashboard, in the
  certification PDF, in MCP `get_capture` and by `@w-r-l/verify`.
- `src/consent-wall.js`: 15 seconds for each look at the page.
- Blocked requests past 500 get no answer.

Tests: `test/screenshot-fallback.test.js`, new cases in the tests for the consent wall,
the verification page, MCP, the certificate and the verifier. In real Chromium: a page
with sections that fade in, are taken out of the document or use
`content-visibility`, a first section as high as the window, a cookie wall with a
backdrop, one in a shadow root, a page that hangs after "Agree", and a page that repeats
every blocked request.

## cnn.com

A page that hangs after "Agree", as cnn.com does on staging, took 240 seconds per
attempt and failed. It now completes as partial, with the screenshot and the HTML from
before the click, `consent.result` `accepted` and `screenshotFallback` `earlier`.
cnn.com itself did not hang in Chrome on a Mac, not even with the cookies of a visitor
from the United States and the same wall: 51 seconds, complete. So the fix is proven
on the local page and not on cnn.com.

The page that repeats every blocked request, with 1,000 images, took 156 seconds, 61 of
them for the screenshot. Now it takes 39 seconds, 2 of them for the screenshot. With
200 images the screenshot still takes 15 seconds.

## Surprises

- Playwright's `fullPage` does not make the window higher. Its name suggests it.
- The freeze was not in the screenshot, where the log ended, but in the consent step
  before it, which had no limit.
- Reading the HTML early let a page through that moved to a dead address during the
  consent step: it was signed as complete, where phase 0305 says it fails. The tests of
  that phase found it. The check now asks where the page is, not where the HTML came
  from.
- The first version made popups worse: their backdrop grew with the window and covered
  the whole page.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private tracker:

- Item 16 (capture audit): findings 3 and 6 are done.
- New, if someone asks: the screenshot from before the consent step can also be of the
  window only. The record says so just for the main one.
