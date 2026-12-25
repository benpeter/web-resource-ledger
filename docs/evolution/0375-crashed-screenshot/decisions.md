# Decisions

## Why four attempts failed alike

Phase 0308 had made the later attempts lighter: they take the screenshot with Playwright's
`scale: 'css'`. That sets the size of the picture and not of the window. The context kept
`deviceScaleFactor` 2 and the window still got 8,000 px high, 2,560 by 16,000 device pixels,
in every attempt.

The logs of staging of the last 36 hours fit that. For the two Wikipedia articles and the
Atlassian agreement the page loaded and was scrolled each time. Then the browser crashed 3 to
62 seconds later, or the screenshot wasn't done after 90 seconds, in the first attempt and in
the ones with `scale: 'css'`. Two captures got through on the fourth attempt, with 1.7 and
2.4 MB, so it is close to a limit and not a fixed defect of the page. That the limit is memory
is a guess: Cloudflare doesn't say, and a local Chromium doesn't crash.

## The steps, in the order WRL tries them

| | device pixels per CSS pixel | window and first screenshot | device pixels in the window |
|---|---|---|---|
| 0 | 2 | 8,000 px | 41 million |
| 1 | 1 | 8,000 px | 10 million |
| 2 | 1 | 4,000 px | 5 million |

Attempt 1 begins with step 0, attempt 2 with step 1, attempts 3 and 4 with step 2. After a
crash the same attempt goes on with the next step, so the reader of a Wikipedia article
waits for one more page load and not for the queue. It loads the page again from the start,
because nothing is left of a crashed tab. Only the next step, and only when the attempt has
taken less than four minutes: rendering has ten at most.

- **Resolution before height.** Step 1 costs sharpness and nothing else. Step 2 reaches
  20,000 px of the page with five screenshots, not 40,000.
- **Shorter pieces are further screenshots.** They exist since phase 0330, with their
  fields, their place in the bundle and in the PDF. A joined picture would have to be
  decoded and written again in the Worker.
- **The window is as high as a piece, not 720 px.** With the usual window, sections that a
  page draws only in view would be blank again. Phase 0308 measured both windows on three
  other pages: 11 of 15 against 9 of 15 got through at two pixels, 24 of 25 against 16 of 17
  at one. Too little to say that the usual window helps.

Blocking images or animations was no option: the capture would show another page.

## The experiment, and what it changed

Branch `exp/crashed-screenshot` had seven variants for staging, one per capture, picked by the
capture ID: 126 captures of nine pages on 2026-12-25. For a screenshot of the page Playwright
sets `captureBeyondViewport`: Chromium may then draw outside the window. It does that also when
the part we want fits in the window. Four pages crashed at nearly every attempt before: two long
Wikipedia articles, wordpressfoundation.org/news and Atlassian's customer agreement.

| | device pixels | `captureBeyondViewport` | those four pages |
|---|---|---|---|
| A, the first attempt until now | 2 | on | 0 of 9 |
| C, the later attempts until now | 2, small picture | on | 0 of 12 |
| D | 1 | on | 2 of 9 |
| F, pieces of 4,000 px | 1 | on | 1 of 8 |
| G, pieces of 2,000 px | 1 | on | 5 of 11 |
| B | 2 | off | 3 of 3 |
| E | 1 | off | 4 of 4 |

So a lighter picture alone, the plan above, would not have saved the Wikipedia articles. All 8
that got through with the option on were of Atlassian's agreement.

- **WRL takes the window when it shows what the screenshot needs** (`screenshotArea()`). The
  window is as high as the page or the piece already, so the picture is the same. A page that is
  wider than the window, is scrolled down or keeps its usual window because of a popup still
  needs a screenshot of the page.
- **The further screenshots as well.** With B and E the first one worked and the next one, still
  taken of the page, crashed: the articles ended at 8,000 px.
- **The steps stay.** At two pixels and without the option, merriam-webster.com still crashed in
  2 of 3 captures and theguardian.com in 1 of 3. At one pixel both got through, 5 of 5.

## One new field

`render.screenshotScale` is `1` when the screenshot has one pixel per CSS pixel. No field
said that, not even for the screenshots phase 0308 already took that way. It is set for those
as well, and for one that was too large for the connection. The rest is told by fields that
exist: `windowHeight`, `moreScreenshots`, `screenshotHeight` and `screenshotClipped`. The
capture stays full, because the picture shows the whole page.

## What counts as a crash

The two reasons a user sees for it: "The browser could not take a screenshot of this page"
and "The browser tab crashed on this page". A page that crashes in the lightest step too fails
with the same message as before.

A crash at the second screenshot, after the cookie banner was answered, stays as phase 0308
made it: the earlier screenshot and HTML are kept and the capture is partial.

## Further screenshots that show nothing

WRL stops at the first one that is blank from top to bottom although the page has text there,
and doesn't store it. It isn't listed in `screenshotBlank` either: that field is about the
screenshots in the bundle, and it would make the capture partial. `screenshotClipped` is true
and the warning "Top of the page only" says how far down the screenshots reach.
