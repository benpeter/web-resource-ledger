# Prompt

Second of four pull requests for file records (2026-12-24). It joins PR 2 and
PR 3 of the spec: split `signDatapackage` out of `src/wacz.js` as its own commit
with a test that pins the signed file, then the API, the table and the legal
texts.

- Migration `0032_file_records.sql` (0031 belongs to another branch in progress).
- `POST /v1/records` signs and timestamps SHA-256 hashes. `GET /v1/records`,
  `GET /v1/records/{id}`, `GET /v1/records/{id}/bundle`, `DELETE /v1/records/{id}`.
- Qualified timestamps per capture were merged after the spec was written. Use
  the same helper (`src/qualified-timestamp.js`), the same field
  `qualifiedTimestamp` and the same order: the value in the request, then the
  account setting. An explicit `true` without an authority answers 503.
- Billing counts qualified timestamps from `usage_counters.eidas_capture_count`,
  so `incrementUsage` with `eidasCaptures` is enough.

From the briefing: "Privacy is the heart of this: a file name, note, hash or app
name never reaches a log; a record is visible to its account only; unknown and
foreign ids answer the same 404; the request refuses unknown fields."

Unit tests stub the timestamp authority. One integration test calls the real
DigiCert service.
