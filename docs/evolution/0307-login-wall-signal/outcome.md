# Outcome

A capture of a page that asks for a login says so, in the API, on the verification
page, in the dashboard, in MCP `get_capture` and in the signed bundle.

- `src/login-wall.js` (new): reads the page after the screenshot and decides
  `dialog`, `form` or `none`. Stored as `render.loginWall`, signed as
  `captureQuality.loginWall`.
- `inspectPageCover()` in `src/capture.js` counts the layer of an open dialog, also
  when neither the dialog nor its parents are fixed to the window.
- `captureSettings.consent.result` can be `paywall`.
- Docs: `verification.md`, `limits.md`, `openapi.yaml`.

Tests: `test/login-wall.test.js`, new cases in `test/verify-page.test.js` and
`test/mcp.test.js`, and integration tests in real Chromium with a page that has a
login dialog, a provider dialog, a login form, a form in a shadow root, a login in
the header, one in a sidebar and a newsletter dialog, and a wall that answers a
refusal with an offer.

## Why the coverage was 0

Facebook and Threads fix the page itself to the window and lay the dialog over it
with `position: absolute`. The old check looked for the outermost fixed element
above each point, found the page, and skipped it because it holds the content. On
algemeiner.com the popup was skipped as if it were the page, because the styles
inside it were counted as text. Recomputed on the audit's saved pages:

| Capture | Before | Now |
|---|---|---|
| social-facebook-page | 0 | 1 |
| social-threads | 0 | 1 |
| news-algemeiner | 0 | 1 |
| social-reddit-sub | 0 | 0.28 |
| co-siemens | 0 | 0.2 |

The other 50 have the value they had. The check takes 13 ms at most on these pages.

## Surprises

- Threads' dialog lies over the page only once the page has settled. Read too early,
  the same page gives 0.
- `\b` in JavaScript knows only ASCII letters, so "Signing you up" was read as
  "Sign in" until the word list ended with a boundary.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private tracker:

- Item 16 (capture audit): findings on login walls, overlay coverage and the consent
  result on corriere.it are done.
- New, if someone asks: login pages that show no password field.
