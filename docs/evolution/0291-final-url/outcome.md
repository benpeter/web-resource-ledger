# Outcome

A capture says where a redirect ended: `render.finalUrl`, signed as
`captureQuality.finalUrl`, only when it is not the requested URL.

- `src/capture.js`: `finalAddress(requestedUrl, pageUrl)`, used for pages and for
  files the browser was redirected to.
- Shown on the verification page, in the dashboard's capture details, in the
  certification PDF, and in MCP `get_capture` and `verify_capture`.
- Docs: a section in `verification.md`, the MCP page, `openapi.yaml`. The example
  in `website-relaunch.md` reads the new address from the capture, and no longer
  from the headers artifact.

Commits: tests eb93285 (red), code 2078391 (green).

Tests: `test/final-url.test.js`, additions in the verification page, MCP,
dashboard, certificate and `packages/verify` tests, and six integration tests in
real Chromium: a redirect on the same host, one to another host, one to a file,
a script that moves the page on its own host, a script that WRL keeps from going
to another host, and an address with unusual characters.

## Surprises

- **A script that goes to another host replaces the page with Chromium's error
  page.** WRL blocks the navigation (`allowsMainFrameNavigation`), and Chromium
  then shows its own error page. If that happens before
  `detectRenderFailure` runs, the capture fails with "The browser showed an error
  page instead of the site". If the script waits 2.5 seconds, the check has
  passed, and WRL signs the error page as a complete capture with HTTP status
  200. `main` does the same. This phase doesn't change it. `finalUrl` is absent
  in both cases, and a test checks that.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private tracker:

- A page whose script goes to another host some seconds after loading is captured
  as Chromium's error page and marked complete. Checking for the error page once
  more before the HTML is read would fail such a capture.
- `@w-r-l/verify` could show the final address, with its next release.
