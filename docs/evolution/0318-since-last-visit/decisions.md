# Decisions

**The history had the right number of versions.** Both counts start a version at each
capture marked as changed. The history also lets the oldest capture start version 1,
marked or not. The page list added 1 to the number of marked captures, which is one too
many when the oldest capture is marked. That happens when the captures before it are
deleted, because the mark stays. Staging deletes captures after 30 days. On 2026-12-25 the
oldest BBC capture there was from 25 November, exactly 30 days old. In production no page
had this on that day, as captures are kept there.

**Fixed in the count, not in the data.** `SITE_PAGES_CTE` counts a marked capture only if
an older complete one is there. Clearing the mark when captures are deleted would lose
what WRL found out, and the old rows would need a migration. For a site with 30,000
captures the query takes 53 instead of 35 ms in SQLite on a laptop.

**The list to compare with comes from the page's history.** `GET /v1/captures` answers
with an offset. The list waited for a `cursor`, which that route never sends, so there was
no second page. Its `url` filter also matches all pages whose address starts the same, and
it refuses `%` and `_`, so the list failed for such pages. The history takes the exact
address and returns up to 5,000 captures in one answer. The list shows 100 at a time.
Above 5,000 it says that these are the newest.

**A quarantined capture is not in the list**, as before. The comparison refuses it.

**A page with one capture says so.** The button used to disappear when it was pressed.

**The line has the time, not only the day.** "Since 1 December" would count captures from
the same day that were there at the last visit. The link carries the same time in `from`,
so the number and the list agree. The date field can only show the day, so the count above
the list has the time too. UTC, like the date fields.

**A break is more than four hours.** Lunch isn't one, a night is. The line stays until the
next break, so it is still there after opening a capture or a reload.

**A visit is when the list was last opened.** What was captured later that day counts as
new, also when the person started it. Noting more moments would hide captures that a
schedule made while the list was open.

**The numbers cost up to three requests** of the 30 a minute for lists, and one when
nothing is new. If they fail, the line is missing and the list works. Back shows the line
without asking again.

**One visit time per account in the browser.** With an API key the dashboard doesn't know
the account, so there is no line. Two browsers have two times. The alternative was a
column in the database, which the task ruled out.

**The line is not above the captures of one schedule**, because it counts all captures.
