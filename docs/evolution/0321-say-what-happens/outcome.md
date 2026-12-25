# Outcome

- The page of a site says what the daily check captures and what it misses, when the
  publish hook was last called, and offers "Capture all pages on a schedule". The
  list of sites, the settings of a site, Add a site, MCP `list_sites` and the email
  about a first run use the same words.
- Settings: "New storage 4.3 GB of 10.7 GB. Counted for this month. Both start at 0
  again on Jan 1, 2027. That deletes no captures."
- A comparison of a rewritten page has the screenshots first, then the old and new
  passages next to each other, one below the other on a phone.

No migration and no change of the API.

## Tests

`test/ui-site-state.test.js` and `test/ui-rewritten-text.test.js` run the dashboard
functions on a small document. The second one uses the words of the report and the
comparison that the API makes of them. The tests that had the old sentences have the
new ones.

A local worker in Chromium at 1280 and 390 px: the page of a site with a daily check
and a hook that was never called, the list of sites, both kinds of comparison,
Settings, and the schedule form that opens from the link. No script errors, and no
page is wider than the screen.

## Left as it is

- The schedule form opens with "Daily at midnight", as for all schedules. The
  estimate below it shows what that costs.
- The HTML comparison under the text still compares small pages character by
  character, so a rewritten page is in short pieces there.

## Backlog changes

`docs/backlog.md` is frozen; no change there.
