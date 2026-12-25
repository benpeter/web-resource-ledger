# Outcome

## What changed

- `src/capture.js`: after everything else, `takeMoreScreenshots` goes down a page that is
  longer than its first screenshot, up to five screenshots in all.
- `src/wacz.js`, `src/warc.js`, `src/stored-zip.js`: the further screenshots are records in
  the WARC, read from storage when the bundle needs their bytes. `unzipInPlace` reads a
  bundle without copying it.
- API: `artifacts.moreScreenshots`, the addresses `/artifacts/screenshot-2` to
  `screenshot-5`, `render.moreScreenshots`. `render.screenshotHeight` is how far down all
  screenshots reach, `render.screenshotClipped` whether the page goes on below them.
  `captureQuality.moreScreenshots` has the list signed.
- The verification page and the dashboard show them below the first, each with the part of the
  page it covers. MCP `get_capture` has a line with the address of each.
- The PDF exhibits (`src/ui/ui-exhibits.js`) go on through all screenshots.
- Docs: limits, verification, MCP, terms history, cases (what a bundle doesn't contain),
  SWGDE page, API reference, terms, internals and the list of log events.

## Measured (local Chromium, from Germany)

43 of 46 pages that seemed long had further screenshots:

| | Middle | 90% below | Most |
|---|---|---|---|
| Time for the further screenshots of a capture | 2.4 s | 5.1 s | 14.7 s |
| Size of one further screenshot | 1.5 MB | - | 7.5 MB |

40 of the 43 pages are shown whole. The other three have 51,463, 62,902 and 66,936 px and are
shown down to 40,000. The first run stopped earlier on five pages: its limit was 40 MB, and it
counted the first screenshot twice, as if a cookie banner had been answered. With 64 MB the
five went on to 40,000 px or to the end of the page, still with the first counted twice.

`@w-r-l/verify` 0.9.0 from npm accepts a bundle of the German Wikipedia page on Marburg with
five screenshots: all five checks pass, and its note says "The screenshot shows the top 40000
px of a 66936 px page". Nothing in the package had to change.

The capture time on staging before and after is measured by the battery before the merge.

## Surprises

- The last screenshot can be a few pixels high: zdf.de was 8,007 px long that day. It is
  kept, so nothing of the page is missing.
- Some pages move while WRL scrolls down. A Telegram channel loads older posts above, and
  each screenshot would have shown the wrong part without following an element.

## Backlog changes

None. The images of a page as files in the bundle stay with
[issue 52](https://github.com/benpeter/web-resource-ledger/issues/52); the docs of cases now
say that they are not in it.
