# Outcome

A case can now show the page that WRL couldn't open, next to the pages it could.

- Migration 0040, table `case_records`. It has to be applied before the deploy.
- `src/case-files.js`: the words, the items for the case, the shared page and the report, and
  `owner-files.csv`. `src/db.js` has the queries, each with the account in it.
- API: `POST /v1/cases/{caseId}/records`, `PATCH` and `DELETE` on one record of a case,
  `caseId` on `POST /v1/records`, `fileRecords` and `counts.fileRecords` in the case, `cases`
  on a record.
- MCP: `case_id` in `create_file_record`, `record_ids` in `add_to_case`, and `get_case` lists
  the files.
- Dashboard: **Add your own file** on the case, the case field in the form, **Add to case** in
  the row of a record, and the question before a record that is in a case is deleted.
- `@w-r-l/verify` 0.10.0 counts the files in its line `Captures`.

## Checked

A local Worker and Chromium at 1280 and 390 px: from an empty case to the form, a record with
DigiCert's timestamp, the add from the row, the case, the Share panel, the shared page, the
report and the download. `@w-r-l/verify` accepted the report ZIP.

The tests of this phase cover an account that adds, edits, removes or reads the record or case
of another one, the limit of 500, and text with HTML in it.

All 3,809 unit tests ran once. One file, `queue-consumer.test.js`, ran into its 10 second limit
for loading the browser library on a busy computer, and passed on its own.

## Surprises

- In the first walk the new control made the table of records 40 px too wide at 1280 px and
  143 px at 390 px. No unit test sees that.
- A record's signature ZIP fails the verifier without `--without-files`, as it should. The first
  README in the download didn't mention the option, so anyone who followed it saw a failure.
- The report ZIP and the CLI said nothing about the files at first: a case with one file and no
  capture was "0 captured".

## Backlog changes

`docs/backlog.md` is frozen; no change there. Nothing new for the private tracker.
