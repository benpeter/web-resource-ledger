# Decisions

## The name gives way, not the header

The header is 56 px high and its row wrapped, so the second line hung over the
menu. The row doesn't wrap any more. The name is the only part that shrinks, and
it ends with an ellipsis. The whole name is in its `title`, and a screen reader
reads the whole text anyway. A menu for the account would be a new control for
two items that fit.

## Tests in a browser

`test/integration/dashboard-layout.test.js` opens the dashboard in Chromium,
signed in by email, and asks the browser what is where. The Worker answers all
requests. `test/integration/dashboard.js` has the setup for further tests of this
kind. The string tests in `test/ui*.test.js` can't see any of this.

## A colour of its own for the borders of controls

`--color-border` is also the line around cards and between rows, where 1.3:1 is
wanted. Fields and secondary buttons have `--color-border-control` (#898580), 3.3
to 3.7:1 on the three backgrounds of the design system.

## The accent colour is a shade darker

`--color-accent` was #3d7c9a, 4.28:1 on the page background. #397491 has 4.77:1,
and 4.6:1 on the muted grey. The verification page and the docs had a darker
colour for their links already. The landing page has its own copy of the tokens
and is not changed here.

## Wrapping

`overflow-wrap: anywhere` for all values in a data grid, not `text-break` on each
ID: the comparison had the same fault as the page of a capture, and the next grid
won't. The date fields of the captures list, new since phase 0317, made the page
379 px wide at 320 px. They stand below each other now up to 420 px.
