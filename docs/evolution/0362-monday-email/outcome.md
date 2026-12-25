# Outcome

Built 2026-12-25 on `feat/monday-email`, on top of `fix/false-alarms`. Tests first, then
the feature. No migration of its own: the column came with 0046 in phase 0360.

- `weekly` is a choice for schedules, sites and pages, in the dashboard, the API and MCP.
- The email comes on Mondays at 07:00 UTC, also when nothing changed.
- The weekly and the daily email list the pages that could not be compared, with the
  reason. `src/checked-pages.js` finds them.
- After a capture, one line offers to capture the page every Monday, with what it costs.
  It opens the form with the page, "Weekly on Monday" and the weekly email.

Measured with 120,000 captures, 20,000 of them in the week, and 5,000 settings in a local
SQLite database: 160 ms for the three queries. They read only the captures of the week.

## Surprises

- "Nothing changed" was wrong in three cases the brief does not mention: first captures,
  changes a setting ignores, and a schedule that captured nothing. Each has its own words.

## Not done

- The list of schedules in the dashboard still counts a page of more than 50 MB as
  captured and does not say that it can't be compared. The finding asked for a line there
  too, the brief for the emails only.
- Changes found after 07:00 UTC on Monday, for example by a schedule that runs at 08:00,
  come a week later. The docs say so.

## Not checked

A real email on a real Monday.

## Backlog changes

None.
