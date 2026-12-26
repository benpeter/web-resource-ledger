# Decisions

## A note next to the capture, not in it

While the page is open, `findHidden()` (`src/hidden-text.js`) writes down at which
elements hidden text begins, and at which it ends inside of one, by their number in the
HTML: `{ "elements": 4371, "flips": [12, 87, ...] }`. The file is
`captures/<id>/hidden.json` in R2, 163 to 1,571 bytes on seven pricing pages. It is in no
signed file, in no WACZ and in no answer of the API, and goes with the capture.

Considered:

- An attribute on the elements in the stored HTML. It would change what is signed.
- The hidden words themselves. A list of numbers is shorter, and the words are in the
  HTML already.
- A D1 column. The rows are read for lists, where nobody needs the note.

When two captures are compared, HTMLRewriter counts the elements of the stored HTML and
finds the ones in the note. It goes through the HTML for the consent boxes anyway. The
note has the number of all elements, too. When that differs from the HTML, the note is
not used and the log has `change.hidden_note_misfit`.

The note is read right before `page.content()`, both sent without waiting in between, so
both describe the same moment.

## What is hidden

What `checkVisibility()` says, a closed `<details>`, and a box folded to no height with
its overflow cut off, which is how many an FAQ hides its answers. `opacity: 0` is **not**
hidden: sections that fade in have it until a visitor scrolls to them, without pressing
anything. So a tooltip that is hidden with `opacity: 0` alone, as on clickup.com, counts
as visible.

The title of the page and the chosen option of a list are visible. Text further down the
page or in a box that scrolls is visible.

## Not known

A page without one visible word has no note: notion.com was hidden as a whole at the
moment of a measurement in phase 0361, because it sets its theme late. The next capture
would show everything. Also not known: captures from before this phase, files, pages
people saved themselves, captures that timed out. Then everything counts, as before, and
`hiddenOnly` is `null`.

## No wave of alerts after the deploy

The setting is off for everybody, and with it off the note only adds words to a report:
which changes are reported is decided as before. `text_hash` and the text that is
compared are the same. The first comparison of a page after the deploy has a note on one
side only, which counts as not known. Three tests in `test/hidden-text.test.js` hold
this: captures from before followed by captures of the same page report nothing, one with
a change is reported once and without the sentence, and a setting saved before the
migration counts hidden text as it did.

Somebody who turns `ignoreHidden` on right after the deploy can get one report about
hidden text per page, from that first comparison.

## Do two captures agree?

Measured on 2026-12-26 with the code of this phase, `performCapture` and a local Chromium,
two captures of each page right after each other:

| Pricing page | Words | Hidden | Words hidden in one capture only | Time for the note |
|---|---|---|---|---|
| asana.com | 2,959 | 63% | 0 | 2 to 3 ms |
| clickup.com | 3,377 | 68% | 0 | 5 ms |
| trello.com | 2,857 | 49% | 0 | 1 to 2 ms |
| slack.com | 5,686 | 82% | 0 | 4 to 5 ms |
| mailchimp.com | 10,289 | 79% | 0 | 3 to 4 ms |
| zendesk.de | 11,198 | 93% | 0 | 4 ms |
| notion.com | 3,691 | 78% | 0 | 3 to 4 ms |

mailchimp.com sent another menu the second time: six places differ, all of them hidden.
WRL says that only hidden text changed, and reports nothing with `ignoreHidden`.

## Hidden where it changed

A word is hidden when it is hidden on its own side of the comparison. So a hidden text
that is shown now with other words is a change a visitor sees. The same words shown or
hidden now are no change, as before: otherwise each slider would be one.

The same words are often there twice, one copy for phones and hidden. When the visible
copy goes, the word comparison can name the hidden one, because the words are the same.
Then the word next to the change is hidden on one side only. In that case WRL counts the
change as visible: a report too many is better than none about a price that is gone.

## Cases and `sameText`

`ignoreHidden` has no say in what a schedule puts into a case, like all the other
settings for change notifications: they are about reports. A case keeps each version of a
page, and evidence that is not collected can't be collected later. The page history does
the same.

## The name

`ignoreHidden`, default `false`, next to `ignoreNumbers`. The dashboard asks the other way
round, "Count text that the page hides", because that is the default and the sentence can
say why.

## The time

The browser has 500 ms for the note. It took 1 to 5 ms. When it takes longer, fails, or
finds nothing visible, the capture goes on without it and the log says why
(`render.default.hidden_text` with `reason`, or `render.default.hidden_text_fail`).
