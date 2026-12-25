# Outcome

## What changed

- `src/capture.js`: when something fixed to the window covers 30% of it or more, WRL presses
  Escape after the screenshot and the HTML. If that closes it, WRL takes another screenshot of
  the top 8,000 px. It is a record `urn:wrl:screenshot:uncovered:<url>` in the bundle.
- `render.popup` says what was pressed, whether it helped and how far the screenshot reaches. It
  is signed in `captureQuality`. The API has the address in `artifacts.screenshotUncovered`.
- The verification page and the dashboard show it below the first screenshot. The warnings,
  the certificate and MCP `get_capture` say what WRL pressed. In the certificate it is a step of
  its own, because a person signs that list.
- Docs: limits, verification, cases, MCP, SWGDE page, API reference, terms, internals and the
  list of log events.

## Measured (local Chromium, from Germany)

| | |
|---|---|
| Shops with a sales popup where one Escape uncovers the page | 8 of 9 |
| Time until the popup is gone, with half a second to fade out | 0.8 to 1.3 s |
| Time for the screenshot | 0.9 to 2.1 s |
| Size of the screenshot | 2 to 8.4 MB |

On a popup that ignores Escape, WRL waits 2 seconds. A capture without a popup takes no longer.

## Surprises

- On two shops the cookie dialog was still there in the measurement, which didn't answer it. A
  capture answers it first.

## Backlog changes

None.
