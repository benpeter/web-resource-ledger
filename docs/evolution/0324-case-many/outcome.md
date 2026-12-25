# Outcome

A case can be filled from the captures list, a site, a crawl and a schedule. It can be captured
again as a whole, watched, and taken along as a CSV file or as cells for a spreadsheet.

- `migrations/0038_case_sources.sql`: `case_id` on `schedules` and `crawls`.
- `src/cases.js`, `src/db.js`: adding by host, the check for a crawl, the changed pages of a schedule.
- `src/crawls.js`, `src/schedules.js`, `src/index.js`, `src/mcp.js`: `caseId` on the way in and out.
- `src/ui/ui-many.js`: the tick boxes, the adder, capture all again, watch and the list.

## Checked

The tests go through the API, the scheduler and the case. The dashboard ran in
Chromium at 1280 and 390 px with stubbed answers: nothing wider than the screen, the buttons work by
keyboard, and the CSV was downloaded and read.

## Surprises

- **Tick all shown** first dropped the ticks made under another filter. The docs said they stay, and
  writing that sentence found it.
- The compare of a schedule needed the capture's text hash, which is written after the capture is
  complete. The case is filled after that step.

## Backlog changes

No change in `docs/backlog.md`. [wrl-backlog#116](https://github.com/benpeter/wrl-backlog/issues/116), a crawl into a case, is
done with this phase.
