# Outcome

A complete capture says what is wrong with it, everywhere it is listed.

- `src/capture-warnings.js`: the labels, and `captureFacts` with title, place and warnings for
  the lists of a case.
- `src/page-title.js`, `src/readable-url.js`: the title of a page, and an address in its own
  letters.
- API: `warnings` in `GET /v1/captures`, `/v1/captures/{id}`, its `/status` and in cases;
  `title` and `capturedFrom` in cases; `render.title`.
- Dashboard: labels next to Complete, a Warnings row on the page of a capture, the count at the
  top of a case. The rows "Login" and "Screenshot" of the capture page are gone, because
  the Warnings row says the same.
- Shared page, report, `record.json`, `captures.csv`, MCP `list_captures` and `get_case`.

No migration.

## Checked

In a browser at 1280 and 390 px with sample answers: the captures list, the page of a capture
and a case, with Arabic and Russian addresses and titles.

## Surprises

- A blank picture under a full-page popup was already measured (`overlayCoverage: 1`). Only
  the verification page said so.
- A title in Arabic went to the right edge of the row, away from the rest. It now starts on
  the left.

## Backlog changes

No change there.
