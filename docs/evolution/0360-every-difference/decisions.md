# Decisions

## Worked out once, with the capture

`detectChange` runs for every finished capture and already reads both texts for their
hashes. It now also keeps how they differ in `captures.changed_places`. The webhook,
the emails and the list of changes read it. A setting with rules (ignored numbers or
parts) compares again, because it compares other texts, and so does one whose last
report was about an older capture than the one before.

`changed_places` names the capture it was compared with. The list shows the places only
if that is the capture it names as the one before. When a third capture finishes late,
the two can differ.

## What a price is

A currency sign or a currency code or name next to a number: `$49`, `49 €`, `USD 49`,
`49.- CHF`, `1.299,00 kr`. The place counts when the price itself, or its currency, is
among the words that changed. "Seats 8 for everybody at $19" with a new number of seats
is no price change.

Left out: a bare number in a price table without a currency. Nothing in the text says
that it is a price.

## `before` and `after` stay

They show the first place on the page, as documented. Integrations read them. The
new list is in `places`, the number in `placeCount`.

## The clock stands still

`diffText` had a time limit of one second for reports and five for the comparison page.
On Workers `Date.now()` does not advance while a request computes, so the limit never
worked there. The HTML comparison had the same problem before. Two texts of 20,000
other words ran for five seconds here, and the time grows with the square.

The limit is on work now. `compareWords` looks for the smallest difference up to 2,000
changed words and spaces. Above that it splits both texts at the words that each has
once and compares the parts between them. A part that still differs more counts as
replaced. The comparison page uses it too, because it had the same problem.

Considered: only a smaller size limit. A rewritten page of 200 KB would then show
nothing, and that is the page on which a new price matters.

## Not in the public record

`changed_places` has words of another capture. Verification links are public, so the
field stays in the row. When the other capture is deleted, the words go with it, also
from `change_events.places`.

## An error answer has no places

"Not found" against a price page is no edit. The list shows the status, as before.
