# Outcome

- The verification page and the page of a capture in the dashboard have a section "Text
  of this page": the title, a sentence about whose words these are, and the text. After
  2,000 characters a button shows the rest.
- The text alternative of the screenshot has the page's title and says where its words
  are. The further screenshots of a long page and the one from before the cookie banner
  keep theirs.
- A file has no such section, and the verification page has none for a capture that is
  held back.
- If the text can't be loaded, or there is none, the section says so.
- `test/dashboard-page.js` runs the script of the dashboard in a unit test. It was in
  `test/ui-said-once.test.js`, and two test files need it now.

## Checked in Chromium

On a local Worker at 1280 and 320 px, with a text of 52,991 characters: Enter on the
button shows all of it, the focus is on the first new word and the page doesn't move. The
accessibility tree has the heading, the title, the sentence and the text as a quotation.
Both pages fit into 320 px. axe-core reports nothing new.

## Left as it is

- The text has no paragraphs or headings: the text artifact is one line, because its hash
  must not change with the layout of a page.
- WRL doesn't store the language of a page. A screen reader reads a German text with the
  voice for English, unless it notices the language by itself.
- Nobody has listened to this with a screen reader.

## Backlog changes

`docs/backlog.md` is frozen; no change there. New for the private tracker: store the
language of a captured page, so that its text and title can have a `lang`.
