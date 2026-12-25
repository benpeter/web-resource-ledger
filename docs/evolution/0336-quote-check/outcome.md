# Outcome

`/v1/verify/{id}?quote=...` says whether a text is in the captured page and shows it with the
words around it.

- `src/quote.js`: the comparison and the quote of a note.
- `src/index.js`, `src/verify-page.js`: the answer as JSON and on the page, with a form and
  **Copy link with quote**.
- `src/mcp.js`: `check_quote`.
- `src/cases.js`, `src/shared-case.js`, `src/ui/ui-cases.js`: the link under a note.
- Docs page "Cite a Web Page".

## Checked

- The page in Chromium at 390 and 1280 px, with and without JavaScript, found and not found. The
  form sends with the keyboard.
- The script on the docs page against a stand-in for the API, for a quote that is there and one
  that isn't.
- A text of 4 million characters takes less than 0.1 s to compare.

## Surprises

- The button "Copy link with quote" was visible without JavaScript: the rule for buttons in the
  design system wins over the attribute `hidden`.

## Backlog changes

`docs/backlog.md` is frozen; no change there.
