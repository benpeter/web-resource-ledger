# Prompt

Third of four phases that fix findings of the capture quality audit of 24
December 2026 (private backlog item 16).

1. Set the window height to the page height, 8,000 px at most, before the
   full-page screenshot, so that sections a page draws only in the window are not
   blank. Set it back if the page grows by more than a limit. Measure the limit on at
   least 25 pages: no page may look worse than before.
2. When the full-page screenshot fails on a partial capture, take the visible window
   and sign it as partial. Say so in the record.
3. The change must not cost more than about a second for an ordinary page.

Added while the work was under way, after cnn.com failed on staging in all eight
attempts of two captures:

4. When the last screenshot fails, take the visible window with a short limit, else
   keep the screenshot from before the consent step. Say in the record which one it
   is. Find out what `page.content()` does on such a page, and don't sign a
   screenshot and an HTML that contradict each other without saying so.
5. Find out why the page freezes. The guess was that blocked requests fail at once
   and the page asks again in a loop. Try it on a local page, and change it only if
   the freeze goes away and no other test gets slower.
6. The consent record must not say that the picture shows the state after the click
   when it shows the one before.
