# Decisions

- **The window is made higher, not the page changed.** Playwright's `fullPage`
  takes the whole document but leaves the window at 720 px, and pages decide by
  the window what to draw. Three ways to do that were behind the audit's blank
  screenshots: fading a section in when it comes into view (aljazeera.net), taking
  it out of the document when it isn't (Mastodon), and `content-visibility: auto`
  (webrecorder.net). A higher window works for all three.
- **5% growth, not the audit's 10%.** A page whose first section is as high as the
  window grows at once when the window does. Measured on 59 pages: those that got more
  blank space from it grew by 9% or more (fotocasa.es 9%, nasa.gov 40%, heatds.com
  74%), so the audit's 10% would have let one through. stripe.com, notion.com,
  github.com and tiktok.com grew by 4% or less and looked right.
  A list that loads more entries grows later, and more entries are no harm.
- **Half of the window covered by something fixed keeps the usual window.** This
  rule isn't in the brief. The backdrop of a cookie wall is as high as the window, so
  in a high window it darkened the whole screenshot and moved the wall to the middle
  of the page. In the usual window it covers the first screen, as a visitor sees
  it. The check also looks into shadow roots, where many cookie tools have their
  banner.
- **The HTML is read in the high window**, so that it matches the screenshot. On
  Mastodon it then has the posts that the screenshot shows.
- **Loading is open while the window changes, and stopped right before the
  screenshot.** Sections that come into the window load their images. They get 2
  seconds at most.
- **Everything WRL does in the page happens in the usual window:** the scroll, the
  consent step, the wait after it, and the check of what covers the page.
- **First the part in the window, then the earlier screenshot.** The first is of the
  same moment as the HTML. It gets 10 seconds, because a page that answers at all
  answers within one or two.
- **An earlier screenshot always comes with the HTML of that moment.** WRL reads the
  HTML right after the first screenshot for this. On a page that hangs,
  `page.content()` waits without end, so the later HTML could not be had anyway.
  The consent record says what WRL clicked, and every place that shows it says that
  the screenshot is from before. `overlayCoverage`, `paywallSignals` and `loginWall`
  are left out, because they describe the page after it.
- **HTML over the 15 million characters still fails the capture.** That is a limit of
  WRL and no hanging page.
- **Each look for a cookie wall has 15 seconds.** The calls had no limit, and this is
  where cnn.com lost its time: the page hung after "Agree", and the look whether
  the wall was gone waited for the queue's own limit. When the page hangs after a
  click on an accept button, the record says `accepted`. After a click on a decline
  button it says `failed`, because nobody can say whether it worked.
- **From the 501st on, a blocked request gets no answer.** The guess about the loop
  was right in part. A page that asks again at once made thousands of failing requests a
  minute, and the connection to the browser was busy with them. Without an answer the
  loop ends. Leaving every blocked request open would also hold up ordinary pages,
  which wait for their last images to load or fail.
- **A screenshot too large for the connection is taken again at one pixel per CSS
  pixel.** Cloudflare's browser sends 32 MiB at most, which is a PNG of about 24 MB.
  With its drawings no longer blank, webrecorder.net was more than that on staging,
  and the capture fell back to the first 720 px, where production still had the
  whole page. Half the resolution keeps the whole page. A Chromium on a Mac has no
  such limit, so the comparison of the 63 pages didn't show it.
- **A second or later attempt takes one pixel per CSS pixel from the start.** This came
  after the release. merriam-webster.com failed in 4 of 5 captures on staging, each time
  after four attempts, where the build before got all five. The high window looked like
  the cause and wasn't: with the usual window the tab crashed as well, and the build
  before had needed up to four attempts too. One build with four variants, one attempt
  per capture, 72 captures of merriam-webster.com, bbc.com and finance.yahoo.com:

  | | high window | usual window |
  |---|---|---|
  | two pixels per CSS pixel | 9 of 15 | 11 of 15 |
  | one pixel per CSS pixel | 16 of 17 | 24 of 25 |

  At one pixel no screenshot failed; the two captures that did had stopped answering
  while WRL scrolled them. The first attempt keeps the sharp screenshot, because most
  pages get through with it.
- **Not done: a second try with a higher window.** YouTube adds a row of videos each
  time the window grows, so one more try would only move the end.

## Measured

63 pages, 97 pairs of screenshots (before and after the cookie banner), each pair from
one page load in Chrome 159 on a Mac in Germany. "Blank" is the share of rows in one
colour.

| Page | Blank before | Blank now | Longest blank stretch before | Now |
|---|---|---|---|---|
| aljazeera.net | 91% | 17% | 7,220 px | 100 px |
| mastodon.social | 92% | 15% | 7,210 px | 40 px |
| aem.live | 88% | 36% | 3,830 px | 370 px |
| threads.net | 68% | 23% | 5,290 px | 1,170 px |
| zdf.de | 68% | 20% | 310 px | 130 px |
| webrecorder.net | 63% | 4% | 3,240 px | 60 px |
| youtube.com, a channel | 52% | 35% | 200 px | 190 px |
| youtube.com, a video | 14% | 2% | 70 px | 70 px |

On docs.webresourceledger.com the share went from 17% to 0, because the line beside
the menu now runs down the whole page. On the other pages it changed by 9 points or
less. Two got 2 points more: example.com, whose text is placed by the height of the
window, and a repository on github.com, whose page got 218 px longer. Both show the
same content as before.
54 of the 97 screenshots were taken in a higher window, the others kept the usual one,
most of them because a cookie wall lay over the page.

Time: 0.5 seconds more in the median, up to 1 second for 73 of the 97, 2 seconds for
one in ten, 4.2 seconds at most (zdf.de, whose images load only now).
