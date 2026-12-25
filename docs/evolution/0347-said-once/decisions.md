# Decisions

## Tests with the whole script

`test/ui-said-once.test.js` runs the script of the dashboard as the page has it,
routes included, with a clock of its own. It lists what a live region that is in the
page already gets as new text. That is the list a screen reader works from, so
"announced once" is one line in a test.

The small DOM of the tests kept the focus on a button that was disabled or removed.
Chrome doesn't, so tests for the focus would have been green with the faults. It
behaves like Chrome now.

## Where the focus goes

- Make report, Create schedule, Add: it stays on the button. The button can be
  pressed again, and what it made is next to it or is announced.
- Capture all: to "Stop" while the list runs, then back to "Capture all".
- Revoke, and Delete for a schedule: the row is gone, so it goes to the heading of the
  keys and to the list of schedules.
- Adding to the last case that was left: to the link of that case.

Somebody who clicked or tabbed elsewhere meanwhile keeps their place, and the page
doesn't scroll to the focus. A list of 200 pages takes minutes.

## The live region of a capture's page stays

The page is drawn again when the capture is complete. A live region that is drawn with
its text already in it is often not read out. So the region is the one part that stays.

## Cost and next runs

Each letter of a schedule's name wrote both again. The form now redraws them only when
the values for the estimate have changed, and writes a text only when it is another one.
The crawl form uses the same code, so it has the first half too.

## "skip" and "note"

The verification page writes the status of each row as a hidden word. "skip" was used
for two things: a check that was not done (a capture without a timestamp), and a
remark about the captured page (cookies, page load, paywall, login, HTTP status). The
remarks are "note" now. The four checks keep "skip", as in the JSON and the command
line.

## The heading of a capture's page

"Capture of", then the page's title in quotation marks, since these are words of the
page, or the address when there is no title. The heading gets the focus, as in the
other views. Before, the link "Back to captures" got it.

## Emails

The title of each of the 13 emails is an `h1` that looks as before. In a list of
changes each page has an `h2`, or an `h3` below the heading of its schedule or site.
The address is part of the visible link, "Compare example.com/pricing", so it doesn't
depend on what a mail program does with `aria-label`. The text part stays as it was: there the address stands
right above the link.

## A wrong link

One page for every address under `/v1/verify/` that opens nothing, the one that a dead
link of a shared case had. It says that the capture may still be running, since the
address is known before the capture is done. HTTP status and JSON are as before. A
withheld capture (451) and a crawl whose list is not made yet (409) still answer JSON
in a browser: they are not wrong links.
