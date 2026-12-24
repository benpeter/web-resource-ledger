# Outcome

The owner of a case can turn on a link, choose whether description and notes
show, copy it, and turn it off. The page behind it is
`GET /v1/shared-cases/{token}`, HTML for browsers and JSON for other clients.

- `src/shared-case.js`: the token, the page and the JSON.
- `src/cases.js`: `PUT` and `DELETE /v1/cases/{caseId}/share`, and `share` in
  every answer that has a case. `src/db.js`: three functions.
- `src/ui/ui-cases.js`: the panel "Share" on the page of a case.
- Tests: `test/shared-case.test.js` (12) and seven more in
  `test/ui-cases.test.js`. The page and the panel were checked in Chromium at
  390 and 1280 pixels with a long name, markup in the name, no captures and a
  dead link.
- The privacy page, the data retention page and the content policy say what a
  shared case means. `OPERATIONS.md` says how to turn a link off after an abuse
  report.

The columns came with the migration of phase 0299, so there is none here.

What surprised: `verifyUrl` pointed to a page that can't verify when a capture
has no bundle. It is left out now, see decisions.

## Backlog changes

None.
