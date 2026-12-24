# Prompt

Cases, part 3 of 6 (2026-12-24): the report. The API came with phase 0299, the
dashboard with 0300.

- `POST /v1/cases/{caseId}/report` answers with a ZIP: `report.pdf` for people,
  `record.json` for programs, `notes.json` with the words of the owner,
  `README.txt`, and WRL's signature with a timestamp in `datapackage.json` and
  `datapackage-digest.json`. WRL keeps nothing.
- With `"notes": false` neither the description nor a note is anywhere in it.
- The signature is made like that of a capture, by `signDatapackage()`. The
  mark in `datapackage.json` is `wrlRecord: { kind: 'case-report' }`.
- Without the timestamp there is no report: 503 and another try. Without
  `TSA_URL` the report comes without a timestamp and doesn't speak of one.
- The PDF comes from HTML in the browser WRL already runs, since the PDF fonts
  of the certificate hold Latin letters only. A note must not load anything
  there. No screenshots.
- The PDF step is one function without a fallback. `page.pdf()` hasn't run on
  Cloudflare yet, so the coordinator tries it on staging before the merge.
- When a capture has a final address, the report shows it.
- 10 reports a minute, apart from the budget for captures.
- The report may not claim more than WRL can show: not that the case is
  complete, that a page told the truth, or how a court will treat it.
- The dashboard gets the panel "Make report".
