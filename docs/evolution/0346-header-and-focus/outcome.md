# Outcome

Built 2026-12-25 on `fix/header-and-focus`. Tests first (e9ded64b and 95474c16),
then the styles.

## What works

- With an address of 45 characters nothing covers a link at 320, 390, 640 and
  1280 px, and no view scrolls sideways at 320 px: captures, a capture, a
  comparison, crawls, cases, a case, sites, a site, page history, chat exports,
  schedules, billing, notifications, settings, the verification page and a shared
  case.
- Shift+Tab from the end of Settings to the top at 640 x 360 px: the focus was
  never behind the header. Four places were hidden before.
- Borders: 1.28:1 before, 3.4:1 now. Footer headings 4.2 -> 5.4, links 4.28 ->
  4.77, line numbers in the comparison 3.3 -> 6.6.
- axe-core 4.14.1 has no contrast finding on these views.

## Left as it is

- axe-core names two lists with wrong roles (captures, empty schedules), the
  missing main heading on the page of a capture (phase 0347), the size of a
  checkbox in Settings and two links in the text of the verification page that
  differ from it only by a line.

## Backlog changes

None.
