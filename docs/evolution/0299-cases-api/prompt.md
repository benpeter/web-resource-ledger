# Prompt

Cases, part 1 of 6 (2026-12-24): the tables, the REST routes and capturing into
a case.

A case is a named group of an account's captures about one subject, with a
description and a note per capture. It is free. The spec (use cases, texts, API,
SQL, tests) was written and accepted the same day, before any code.

This phase covers its first two steps:

- Migration `0036_cases.sql` with the columns of all later parts, since each
  migration is applied by hand before the merge.
- `POST` and `GET /v1/cases`, `GET`, `PATCH` and `DELETE /v1/cases/{caseId}`,
  `POST /v1/cases/{caseId}/captures`, and `PATCH` and `DELETE` on
  `/v1/cases/{caseId}/captures/{captureId}`.
- `caseId` on `POST /v1/captures` and `POST /v1/captures/batch`, `case_id` on
  the MCP tools `capture_url` and `batch_capture`.
- Item numbers start at 1, go up by 1 and are never used again. Deleting a case
  keeps its captures. A capture that is deleted leaves its cases.
- Another account's case answers like an unknown one on every route, and no
  public answer says which case a capture is in.

Later parts: the dashboard (0300), the signed report (0301), the shared page
(0302), the download and the MCP tools (0303), the guide and the verifier (0304).
