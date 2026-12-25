# Outcome

Built 2026-12-25 on `fix/false-alarms`, on top of `feat/every-difference`. Tests first,
then the fix.

- The three pairs of real captures from the finding (asana.com, trello.com, clickup.com)
  have no difference left.
- `src/consent-boxes.js` has the containers of 28 tools. `detectChange`, the reports with
  and without rules, and the captures a schedule puts into a case use the same text.
- The page history has a `textHash` for each capture, in the API and in the CSV, because
  the captures of one version can have different ones now.
- The docs say what is left out, that hidden text counts, and why.

## Surprises

- Importing `selectorRemover` from `change-watches.js` made a circle of imports, and the
  Worker did not start. It is in `consent-boxes.js` now, which imports nothing.
- HTMLRewriter gives up on a tag of more than 3 MB. That was so for settings with
  `ignoreSelectors` before too, and is fixed for them as well.

## Not done

Text the page hides still counts, against the brief. The numbers are in
[decisions.md](decisions.md).

## Not checked

The pages of the finding on staging, twice in half an hour, from two cities.

## Backlog changes

None.
