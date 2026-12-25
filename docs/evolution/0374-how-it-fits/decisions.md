# Decisions

All five findings were real. Each has a test that failed before the fix.

## One condition for "the text may be cut off"

`wholeTextSql()` in `src/page-version.js`, next to the other two rules for what can be
compared. The reasons for a partial capture are one list in `src/capture-warnings.js`
that the SQL and `partialBecauseBlank()` both use, so a new reason counts in both.

The other uses of `render_quality` in SQL stay as they are:

- `findRecentCapture` (reuse): a screenshot with a blank part is a reason to capture again.
- The state `partial` in the page list of a site: it says that the page needs attention and
  offers "Capture again", which is right for a blank screenshot too.

## A block page stays out of the case

The docs said "the first capture of each page, and after that each one whose text differs".
By that a block page went in as a change, and the unchanged page after it as another. A
refusal is no version of a page anywhere else in WRL since phase 0350, so a case now follows
the same rule: HTTP 401, 403, 429, 503 and login forms stay out, 404, 410 and 500 go in. The
capture stays in the account, and the owner can add it to the case. The docs and the API
description say so.

A page that refuses WRL from the first run on therefore leaves its case empty. Before, the
case got one block page.

## The deleted capture says what to compare

`deleteOwnCapture` reads the window and whether the capture showed the page with the row,
before the row is gone. The other way, looking for the captures whose summary names the
deleted one, misses those that the backfill of old captures compared, which have no summary.

## The verifier

The note has the places of the blank parts, as the verification page has, and starts with
"Partial capture:" when that is the only reason. Numbers are written without a comma, as in
the tool's other notes. When the page also ran out of time, there are two notes.

## Where the note on rollbacks is

`docs/INTERNALS.md` says nothing about deploys and rollbacks. `OPERATIONS.md` has a section
on them, so the KV key is there.
