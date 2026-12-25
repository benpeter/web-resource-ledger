# Outcome

Built 2026-12-25 on `fix/same-window`, on top of `fix/publish-hook-paths`. Tests
first, then the fix.

- The four captures of the finding are "4 captures, 1 version".
- New fields: `viewport` for versions, changes and the two captures around `at`,
  `withoutPage` in the page history, the column `window` in its CSV.
- The page history, Recent changes and "Compare with another capture" name the
  window when it isn't 1,280 by 720. MCP `get_page_history` and `list_site_changes`
  do too.
- Checked in Chromium at 1280 and 390 px with the answer of `buildPageHistory`.
  The first picture showed a wrong sentence: "The last capture by 08:30 is from
  Dec 20" while one of the other size was made at 08:00. The rule for `before` is
  from that.

## Not checked

A phone capture on staging.

## Left as it is

A page whose only captures show a login form has the state "On record" in the site
tree, with 0 versions.

## Backlog changes

None.
