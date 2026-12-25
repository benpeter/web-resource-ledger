# Decisions

## No capture of all pages every 30 days by itself

The report suggests capturing each page again after some days, whatever the sitemap
says. That costs money which nobody agreed to:

- Ten sites of 500 pages are 5,000 captures a month. 200 are free and the others
  cost EUR 0.05 each, so up to EUR 240 a month.
- The people who have the daily check on today turned it on with the words "captures
  pages that are new or have a later last-modified date". A new rule for them would
  break that promise.
- An account without a payment method would use up its free captures on pages that
  mostly did not change, and new pages would then be left out.

A new setting that is off by default would solve the money question. It would need a
migration, an estimate, a page limit and a frequency, and WRL has all of that: a
schedule that crawls a website. So the site's page says what the check misses and
opens the schedule form with the site filled in. The form shows how many captures a
month that makes and what they cost, and nothing is saved before the person says so.

## What the page of a site says

"Kept current" is a claim about the record. WRL can't know whether it is true: the
hook may never be called, and the sitemap may never change its dates. The page says
what WRL does, when the hook was last called or that it was never called, and what
the last check did. The date of the last capture stands in the line above.

The API field `keptCurrent` keeps its name and its values, because it says which of
the two are set up. A record without any of them is still "not kept current".

When the sitemap has no dates, the result of the check says so already ("finds new
pages but not edited ones"). The sentence about unchanged dates is left out then, and
the link to the schedule stays.

## Storage

The number is the size of the captures made this month, against a monthly allowance.
The label is "New storage", and the line below it says that both numbers start at 0
again and that this deletes no captures. "Your captures are kept" would be wrong for
an operator who sets `CAPTURE_RETENTION_DAYS`, as our staging does. That the new
month deletes nothing is true everywhere.

## When a comparison shows whole passages

When more of the text in both captures is different than the same, counted in
characters, with something added and something removed. Text that was only added can
be read with marked words, however much it is.

The dashboard builds the passages from the answer it gets already. Unchanged words
between two changes belong to both captures, so the old passage is the removed and
the unchanged words in order, and the new one the added and the unchanged words. An
unchanged stretch of 60 characters or more, about ten words, ends a passage. The API
is unchanged: a program can do more with single words.

Characters and not words, because Chinese and Japanese text has few spaces.

The passages are not struck through. A long text with a line through it is hard to
read, and each passage has the name of its capture on top.

## Not in here

The report also asks for a way to send a comparison to somebody. That is a feature of
its own.
