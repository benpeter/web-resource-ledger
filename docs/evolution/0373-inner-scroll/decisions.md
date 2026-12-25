# Decisions

- **The window gets higher, not the box.** The prompt asked for the height of the content on the
  box. For that every element around the box has to change too, because each of them ends at the
  height of the window. But the box is as high as the window leaves it. In a window that is higher
  by what the box hides, it shows everything, and no style of the page is touched. That is the
  same step WRL has taken for long pages since phase 0308, with the same checks behind it.
- **When it doesn't work, the usual window comes back**, and the screenshot is what it was before
  this phase. The test is whether the box got the height: at least 80% of what the window gained
  has to show more of it. Google Groups gives 14% to the description above its list. A box with a
  fixed height gains nothing, and sections as high as the window grow with it.
- **The box has half a second to follow.** On docs.stripe.com the height is animated for about a
  quarter of a second, and a look right after the change saw no difference.
- **Once more after that**, by what is hidden then. That covers Google Groups and lists that load
  more (Twitch).
- **More empty space at the end doesn't count.** Pages on Notion keep 30% of the window empty below
  their text, so the box grew with the window, and the first version sent them back to the usual
  window. WRL measures where the last element ends, and leaves out what the higher window adds
  below it. Elements of at most 1 px don't count, because Notion has one at the very end.
- **Only on a page that has nothing to scroll itself.** All others get the window they had before.
- **The record names what is still hidden**: `render.scrollBox`, `{ shown, height }`, signed into
  the bundle, and the warning `inner_scroll`. The capture stays "full", as with a page that is
  longer than its screenshot, because the page loaded completely.
- **Which box counts.** At least half as wide as the window, because the menu beside the text
  scrolls on most documentation sites (230 to 330 px wide on the seven measured). Visible, because
  a closed menu often lies over the whole window with an opacity of 0. On a page that scrolls
  itself, only from a tenth of the height of the page on, because of code samples. Of 30 pages
  looked at, six had a wide box that scrolls: docs.stripe.com (664 of 13,669 px), Instagram,
  YouTube's cookie dialog, a dialog on Trello, a cookie text on booking.com and a code sample on
  Stack Overflow. The last two are below a tenth.
- **"The HTML has the rest if the page had loaded it."** Lists that load as you scroll, and Google
  Docs, which draws its text, don't have it.

## Not done

- **A box longer than 8,000 px gets no further screenshots.** Those scroll the window, and here
  they would have to scroll the box. The record says how much is missing.
- **Frames.** A page that has its text in a frame that scrolls isn't noticed.
- A schedule on such a page can report one change after this goes live, when the higher window makes
  a list load more entries into the HTML.
