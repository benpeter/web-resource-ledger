# Outcome

On tradingview.com WRL opens the settings, switches everything off and saves. Settings it
opened and can't save are closed again.

- `src/consent-wall.js`: `inConsentOverlay()` in the scan, `closeSettings()` in the wall
  step, and up to three more looks after a click on the settings.
- The log event `render.default.consent_wall` lists `close:Escape` and `close:<label>`. It
  was missing in `coralogix-events.md` and is there now.
- Docs: `verification.md`.

Tests: `test/integration/fixtures/consent-wall-dialog.html` has TradingView's layout, taken
from the stored HTML and the site's own script. With the old code it gave the clicks from
staging, `settings:Manage` and nothing else, with the same two elements marked. Four cases
in real Chromium: it fills at once, it fills after 1.6 seconds, it closes on Escape, it
closes only with its X. One unit test for a page that hangs on the Escape key.

## Tried on real sites, from Germany

| de.tradingview.com/chart/ | Clicks | Dialog afterwards |
|---|---|---|
| Old scan, made to open the settings | `settings:Verwalten` | open |
| New scan, made to open the settings | `settings:Verwalten`, `save:Einstellungen speichern` | closed |
| New code as it is | `decline:Nicht erlauben` | never opened |

On 161 live pages the old and the new scan were run one after the other. 158 could be
compared. 155 gave the same buttons, 39 pages had a wall. On mastodon.social, Threads and a
Facebook page the new scan also reads links in sticky bars, none with a label WRL clicks.

## Surprises

- The brief had the choice between opacity, animation, `inert` and size. It was the
  position.
- The notice seen from Germany has a refusal. On staging, in the United States, WRL found
  none and opened the settings.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private tracker:

- New: the scan marks buttons with `data-wrl-wall`, and the marks stay in the HTML that is
  signed. They should go before the HTML is read.
