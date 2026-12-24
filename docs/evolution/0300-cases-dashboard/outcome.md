# Outcome

Cases work in the dashboard: the list, New case, the page of a case with notes,
Edit and Delete, the select in both capture forms, the row on a capture's page
and the prompt after 5 captures in a day.

- `src/ui/ui-cases.js` has all of it. `ui-shell.js` has the routes, `ui-auth.js`
  the link, `ui-submit.js` and `ui-detail.js` a few lines each.
- Tests: `test/ui-cases.test.js` (35), on `test/mini-dom.js`.
- Checked by hand in Chromium with a stubbed API at 1280 and 390 px: no case,
  empty case, 106 captures, a URL of 400 characters, a name with markup, an open
  note editor while a capture finished, both questions, a keyboard-only New case.
  No sideways scrolling and no script errors.

The panels for the report, the download and the link follow in 0301 to 0303.

## Backlog changes

None.
