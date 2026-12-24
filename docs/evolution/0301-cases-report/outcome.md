# Outcome

`POST /v1/cases/{caseId}/report` makes a report, and the dashboard has the panel
"Make report" on the page of a case.

- `src/case-report.js`: the files of the report and their texts.
- `src/pdf.js`: `htmlToPdf()`, one HTML page to one PDF.
- `src/cases.js`: the route. `src/ui/ui-cases.js`: the panel, which follows
  while captures run.
- `getOrCreateSession()` in `src/capture.js` is exported now.
- Tests: `test/case-report.test.js` (14) with a stand-in for the browser,
  `test/integration/case-report.test.js` (2) in a real Chromium: 500 captures,
  tags and outline, and a page full of things to load that loads nothing. Three
  more in `test/ui-cases.test.js`.

A report made outside the Worker, with a throwaway key and a live DigiCert
timestamp, passed all five checks of `packages/verify` 0.7.0.

Two things are open:

- `page.pdf()` has not run on Cloudflare. The coordinator tries it on staging
  before the merge.
- The verifier says "This capture has not been modified" for a report too, and
  it doesn't notice a file someone added to the ZIP. The README in the ZIP says
  that only the listed files are covered. Both change with `@w-r-l/verify` 0.8.0
  in phase 0304.

## Backlog changes

None.
