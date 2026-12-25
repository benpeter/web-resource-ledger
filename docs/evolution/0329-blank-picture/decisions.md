# Decisions

- **Why the pictures were blank.** Since phase 0308 WRL makes the window as high as the page
  before the screenshot, and goes back to 720 px when something fixed to the window covers
  half of it. Shops open a popup with a backdrop, so the window stayed at 720 px. Sections
  that are drawn only while they are in the window were then blank. Allbirds and Brooklinen
  also cut the page off at the height of the window while the popup is open. The two staging
  captures of allbirds.com from the test (`cap_a9cf2d6a36b24cc292a6eab5f68cc71c`,
  `cap_13b52b560dda4a119e098ef469a51d52`) have `windowHeight` 720 and `overlayCoverage` 1.
- **The popup is held where it is, and nothing is closed.** Before the window grows, WRL
  gives everything fixed to it the place and size in pixels it has at that moment, and takes
  that back right after the screenshot, before the HTML is read. The top of the picture
  shows the popup as a visitor sees it, and the page is below it. Closing the popup was the
  alternative. WRL would have to say what it pressed, and some popups add a cookie or load
  other content when they close (see phase 0331 for that question).
- **WRL checks that it worked.** At least 90% of the points where a visitor sees the popup
  have to show the same element in the high window. If not, or if a popup still covers half
  of the high window, the window goes back to 720 px as before.
- **A page that is fixed itself doesn't count as a popup.** The Guardian fixes its `body`
  while the banner is open.
- **A blank stretch is measured in the picture, then the page is asked.** One colour over
  300 px or more, and at least 200 characters of text in the page at that place. The colour
  alone would mark pages with empty space of their own.
- **The PNG is read in the Worker, row by row.** Asking the browser to decode it would send
  5 to 10 MB back to it. As pixels the picture is up to 160 MB, more than the Worker has, so
  the check unpacks 16 KB at a time. In Node on this Mac it took 0.3 seconds in the
  middle of 107 pages and 2 seconds at most; the Worker may use 60 seconds of CPU time.
- **Such a capture is `partial`, not failed.** The HTML has the text, and the top of the
  picture is right. `render.screenshotBlank` lists the stretches and is signed with the
  other facts about the screenshot.
- **WRL waits for an answered banner to close, at most 4 seconds.** The refusal had worked
  on allbirds.com. Consentmo, the consent app of many Shopify shops, then shows "Your choice
  was saved" in the same banner for four seconds, and WRL took its picture after 2.5. WRL
  now looks every 250 ms whether something fixed with a text about cookies is still on top.
  When it stays, the capture goes on, and the log has `bannerClosed: false`.
- **Pages with sections as high as the window** (vercel.com, rothys.com) still get the usual
  window, because the sections would grow with it. When something is blank there, the capture
  now says so.
