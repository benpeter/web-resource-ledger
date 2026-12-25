# Decisions

## One module says what can be compared

`src/page-version.js` has two pieces of SQL: the window of a capture
(`captureSettings.viewport`, 1280x720 when none is on record) and whether it shows
the page. Change detection, the backfill, the page list, the changes list, the page
history and the change notifications use them. The crawl comparison reads
`text_changed` and only compares captures of crawls, which run in the usual window,
so it needed no change.

## The flag stays, no migration

`text_changed` is still written once per capture. A capture gets it against the
right predecessor now. Production had no row to repair on 2026-12-25: 382 complete
captures, none in another window, one refusal, and no change measured against
either. On staging the wrong versions of the persona tests stay.

## What a refusal is

HTTP 401, 403, 429 and 503, the statuses `src/site-refusal.js` slows a crawl for,
and `render.loginWall` = `form`, a page that is little more than a login form. Not:

- 404, 410 and 500: the page is gone or broken, and that is worth a version. Phase
  0272 had left open whether an error answer starts one.
- `loginWall` = `dialog`: the page is there behind the dialog.

A site owner's own login page is therefore never a version. Its captures are in the
history under "Captures without the page". The other way, a rule that depends on
what else was captured, would change the numbers of old versions later.

## The number in the page list

One number per page has to do. It is the highest version number of one window size.
The sum would make two versions of a page that was only seen at two sizes, and three
after one edit.

## "What did this page say on"

The answer names the last capture by then, whatever its size, because "the last
capture by 24 December is from ..." has to be true. The next one is of the same size,
else WRL couldn't say whether the text is the same. The page says "in a window of
the same size" when there are several sizes.

## Emails and the webhook

403, 429 and 503 are still reported as "answers with an error now" when two captures
in a row show one. That is a message about the site and no version. Login forms are
left out. A page that changed at two sizes is one entry in an email, with the
comparison at the usual size.
