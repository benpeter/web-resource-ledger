# Decisions

## Stored as `daily` with a flag

`change_watches.email` has a CHECK for `off`, `daily` and `immediate`, and SQLite can't
change a CHECK without building the table again. The choice `weekly` is stored as
`email = 'daily'` with `weekly = 1`, a column of migration 0046. The API, MCP and the
dashboard only know `weekly`. If a deploy is rolled back, the older Worker sends these
accounts a daily email, and not none.

## The week starts when it is chosen

`last_email_at` gets the time of the choice, and then the Monday of each email. So the
first email comes on the next Monday, and not a minute after saving. The same column
decides which of two overlapping ticks sends the email. Changes that waited for the daily
email go into the first weekly one.

## Nothing new for settings from before

Every setting from before the migration has `weekly = 0`. Three tests ("the first Monday
after the deploy") hold that `off`, `daily` and `immediate` send nothing about quiet pages
and about pages that can't be compared.

The brief says that the daily choice names the pages that could not be compared too. They
are in the daily email when there is one. A day with only such pages still has no email.
Otherwise every account with a page of more than 50 MB would get an email each day from
the deploy on. Somebody who wants to hear about them in any case chooses once a week.

## What "checked" means

A page counts as checked when one of its captures in the week can be compared and has an
earlier one to compare with. The rule for a capture that can be compared is the one the
alerts use (`VERSIONS`), and a capture belongs to the setting that would report it. The
other pages are named with a reason or counted as captured for the first time. "15 pages
checked, nothing changed" for 15 first captures would be wrong, and it would be the first
email most people get.

When a page changed and the setting left the change out, the email says "nothing changed
that your settings report".

A page that answered HTTP 404 last week was reported then. This week it is in the list,
because it is not compared any more.

## Settings without a capture are named

Added to the brief. With two schedules, "15 pages checked, nothing changed" hides that one
of them stopped. The email names each schedule, site or page without a capture in the
week. For the same reason the email also comes when nothing was captured at all.

## The offer replaces the one there was

The capture page and the list had "To hear about it when this page changes, watch this
page", which opened the form with a daily capture and a daily email. It is now the line
from the brief. The list names the address, because it has more than one page. The cost is
a fixed sentence: one page each Monday is always 4 or 5 captures a month. The form shows
the exact cost for the account.

## Names

"Weekly digest" keeps its name, because it is in the emails, the API and the docs. Its
description says that it counts captures, and where the changes are.
