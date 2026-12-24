# Decisions

## Compare with the reported version, not first with the capture before

The spec stops as soon as the text equals that of the capture before. That
hides a change from a schedule: the schedule captures version A, somebody
captures version B by hand, and the next capture of the schedule shows B too.
It equals the capture before, but nobody told the schedule's owner about B. So
a capture with a setting is compared with the version that was reported last,
whatever is between them. The text hash makes this one query when nothing
changed. Without a setting there is no reported version, so `capture.changed`
compares with the capture before, as in the spec.

## A single passing error is not a version

For a new setting the first version is the last full capture from before it was
made. If that one shows a 503, WRL takes the version before. Otherwise the next
normal capture would be reported as "back" after an error nobody heard about.
404 and 410 count as versions: a page that was gone when the user turned the
notifications on and answers again is worth a report.

## `back` compares with the version before the error

`previousCaptureId`, the words and the excerpts of a `back` event are about the
last version before the error, because comparing a page with its error page says
nothing. `previousHttpStatus` is the status of the error.

## The excerpt shows real numbers

With `ignoreNumbers` WRL compares texts in which each number is `0`. An excerpt
from these texts would show wrong numbers. So the place comes from the compared
texts and the words from the page. "12:01", "1,204.50" and "26.12.2026" are one
number each. Else 999 and 1,000 would still differ.

An excerpt starts at most 40 characters before the first character that
differs. Texts in Chinese or Japanese have almost no spaces, so counting words
alone would show 160 characters without the change.

## Files and very long pages

A file, such as a PDF, has no words. Another file is reported with `null` for
the words and excerpts, whatever `minWords` says. The same goes for a page with
more than 500 KB of text, the limit of the text comparison.

## One second for the comparison

`diffText` may take 5 seconds, which is fine for a person who opens a
comparison. A page that was replaced entirely uses all of it. For the
notifications the limit is one second. After that the rest of the text counts
as replaced, so the numbers can be higher than on the comparison page.

## No DNS lookup for a page address

The spec checks the address with `validateUrl`, which looks the host up. WRL
does not open the address, and a page can be muted because its host is gone. So
only the form of the address is checked, and it is stored the way captures
store it (`https://example.com` becomes `https://example.com/`).

## `PUT` changes only the fields it gets

As `PUT /v1/sites/{host}` does. So muting a page keeps its other settings.

## No `email` field yet

The spec has the field in this phase and the emails in the next one. Between
the two, an account could set `email: "daily"` and get nothing. The field, its
answer `emailBlocked` and the account switch come with the emails in phase
0311. The columns are in migration 0035, so that phase needs no migration. A
change of a setting without emails is stored as already handled, so turning
emails on later never sends old changes.

## 5,000 settings per account

The spec has no limit. The list answer holds all settings, and a page address
can be any address, so an account could store any number. One schedule or site
covers any number of pages, so 5,000 is far above what a person sets by hand.

## Two modules

`src/change-watches.js` has the settings and their routes,
`src/change-notifications.js` the rules. The spec has one file; the settings
are used by the schedules and the MCP tool without the rules.

## `last_change_at` in `change_watches`

Not in the spec's table. The API shows the time of the last change, and reading
it from `change_events` would scan all changes of a setting for each one in the
list.
