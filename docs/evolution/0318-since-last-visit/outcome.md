# Outcome

After a break the Captures page says how many captures are new, failed and changed. The
list to compare with has every capture of the page. A site counts versions as the history
of the page does.

## What changed

- `src/ui/ui-submit.js`: the line, and a time in `from` in the page's address.
- `src/ui/ui-detail.js`: "Compare with another capture" reads the history of the page.
- `src/db.js`: `SITE_PAGES_CTE` no longer counts the oldest capture as a change. A site's
  "last text change" follows the same rule.
- `test/captures-page.js`: the Captures page on a small DOM, moved out of
  `test/ui-find-captures.test.js` so that both test files use it.
- Docs: `sites.md`, `openapi.yaml`.

## Surprises

- "Load more" in the list to compare with never worked, for any page.
- The list failed completely for an address with `%` or `_`. The report didn't have that.
- The version count was first suspected to be wrong everywhere. A query over production
  found no such page; staging showed that deleted captures are the cause.
- The first version of the new count gave 0 versions for a page with one capture left, if
  that one was marked as changed. The first test had a failed capture before it, which hid
  the mistake.

## Commits

- Tests first: 0dd6e351
- Code: 6a3ad636
- One capture left, test and fix: 1bfc784a, 6a51a21b

## Verified

- `test/ui-since-last-visit.test.js` (17 tests) and a new test in `test/sites-api.test.js`
  that compares the page list with the history after captures were deleted.
- The real Worker under `wrangler dev` with 998 captures, 367 of one page, in Chromium at
  390 and 1280 px: the line and its three links, Back, reload, all 367 captures to compare,
  and "367 captures · 156 versions" on the site and in the history.
- Not tested: a deployed Worker with D1, Safari and Firefox, a screen reader.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private tracker:

- The privacy page names the session cookie as what WRL sets in the browser. It should
  name the time of the last visit in the browser's storage too.
