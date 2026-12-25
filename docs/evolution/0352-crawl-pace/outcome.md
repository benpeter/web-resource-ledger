# Outcome

Built 2026-12-25 on `fix/crawl-pace`, on top of `fix/same-window`. Tests first, then
the fix. No migration.

- `choosePages` picks by captures in progress and by the longest wait. Tests with one
  free slot a minute show that every run gets its turn: two runs in each of two
  accounts, a slot that is free every second minute, a crawl next to a schedule that
  is due every minute, 51 runs in one account, and an account with slow pages.
- `estimatedEndAt` comes from the pages started so far and doesn't move with the
  clock. New field `waitingForOthers`, shown in the dashboard and by MCP `get_crawl`
  and `list_crawls`.
- The page of a crawl and MCP say how many pages are over the page limit.

## Not checked

Staging with several accounts at work. Staging has 2 slots for everybody, so crawls
still wait there. They now say so.

## Backlog changes

None.
