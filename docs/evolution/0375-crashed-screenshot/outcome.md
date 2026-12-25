# Outcome

WRL takes screenshots of the window and no longer of the page, wherever the window shows
enough. That option of Chromium was what crashed the browser on long Wikipedia articles. A page
that crashes it anyway is loaded again in the same attempt, and the browser draws a quarter of
the pixels, then an eighth. The capture says that its screenshot has one pixel per CSS pixel.

- `screenshotArea()` in `src/capture.js`, for the first and the further screenshots.
- `SCREENSHOT_STEPS` in `src/capture.js`, with `deviceScaleFactor` and `pieceHeight` as options
  of the renderer.
- `render.screenshotScale`, signed in `captureQuality`. The verification page, the
  certification PDF and MCP `get_capture` say it. No migration.
- `capture.lighter_screenshot` in the logs, with the step.
- No further screenshot that shows nothing from top to bottom, and none after it.

Tests: which step each attempt begins with, the next step after a crash, no repeat after
another failure or a long attempt. In real Chromium: both lighter steps on a page of 18,060
px with sections that are drawn only in the window, and a page that is blank from 7,060 px on.

## Surprise

The first version of this phase only made the picture lighter. Its experiment showed that this
wouldn't have helped the pages it was for. A local Chromium doesn't crash, so its tests couldn't
say that. The numbers are in [decisions.md](decisions.md).

## Backlog changes

`docs/backlog.md` is frozen; no change there. Nothing new for the private tracker.
