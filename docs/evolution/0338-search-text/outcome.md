# Outcome

Words on a page find its captures: `GET /v1/captures?q=`, MCP `list_captures`, the box on the
Captures page. Inside a case: `GET /v1/cases/{caseId}?q=`, MCP `get_case`, **Find in this case**.

- `migrations/0041_search_text.sql`: the index, its table and the triggers. Apply it before the
  deploy.
- `src/search-index.js` writes, `src/search.js` reads and backfills.
- `src/change-detection.js` puts a capture in when it has its text hash.
- `openapi.yaml`, the docs pages Sites, Cases and MCP, the privacy policy.

## Checked

- 15 tests in `test/search-text.test.js` with the real D1 of workerd, among them two accounts with
  the same page, a withheld capture, a deleted capture, a deleted account, and the query plan.
- The dashboard in Chromium at 390 and 1280 px, with answers from a stand-in for the API.

Not checked: a search on staging, because the migration isn't there yet, and the time of the R2
reads for a page of 100 results.

## Surprises

- A NUL character in `q` ends the query for FTS5, and the answer was 500. Control characters count
  as spaces now.
- The items of a case came without the names of their files. So the link to the quote of a note
  (0336) also appeared for PDFs, where WRL can't compare anything. That is fixed here.

## Backlog changes

`docs/backlog.md` is frozen; no change there.
