# Outcome

A page that crashes the browser at the screenshot is loaded again in the same attempt, and
the browser draws a quarter of the pixels, then an eighth. The capture says that its
screenshot has one pixel per CSS pixel.

- `SCREENSHOT_STEPS` in `src/capture.js`, with `deviceScaleFactor` and `pieceHeight` as options
  of the renderer.
- `render.screenshotScale`, signed in `captureQuality`. The verification page, the
  certification PDF and MCP `get_capture` say it. No migration.
- `capture.lighter_screenshot` in the logs, with the step.
- No further screenshot that shows nothing from top to bottom, and none after it.

Tests: which step each attempt begins with, the next step after a crash, no repeat after
another failure or a long attempt. In real Chromium: both lighter steps on a page of 18,060
px with sections that are drawn only in the window, and a page that is blank from 7,060 px on.

## Not proven here

Whether the lighter steps get the pages through on Cloudflare's browser. A local Chromium
doesn't crash at them, so the tests fail the first rendering by hand. The experiment on
staging has to show it.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private tracker: if the experiment
shows that `captureBeyondViewport` is the cause, the first attempt can do without it.
