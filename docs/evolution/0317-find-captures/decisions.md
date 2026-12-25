# Decisions

**One new filter, `url_contains`.** `url` matches the start of the address, and `https://`
is part of it, so "bbc" found nothing. `host` needs the whole name. The new filter looks
for the text in the host and the path. It ignores case and a scheme at the start, and it
finds `münchen.de` and `straße`, which a URL stores encoded. It has no wildcards.

**It reads an index, not the rows.** `idx_captures_tenant_host_url` (0021) has the
address of every capture. The filter looks there first and takes the rows afterwards. With
100,000 captures of one account in SQLite on a laptop, a request (rows and count) took 50
to 250 ms, depending on how many match. Looking in the rows took 160 ms when nothing
matched, with everything in memory and rows of 3 KB, and on D1 those rows are read from
disk. A test checks the query plan. No migration.

**Lists have a rate limit of their own, 30 a minute.** Listing counted against the 10 a
minute for captures. With a search box, ten searches would have used up the minute, and the
next capture would have been refused. 30 is below `CAPTURE_IP_GUARD` (50 a minute per IP
address, shared), so there is room for captures. No production account had a raised limit
on 2026-12-25, so nobody gets less than before.

**The page waits for the rate limit by itself for up to 60 seconds.** That is the whole
window. The button counts down and the line above it says what is going on.

**The rows of a list are kept in memory, not in the address.** The browser history holds
the number of the list, and the page keeps its rows and its place. Back shows them without
a request. A link to Captures loads the list anew, also after a while on another page. The
"Back to captures" link on the page of a capture does the same as Back. After a reload the
rows are gone, but the filter stays.

**A search makes one step in the browser history.** The first letters add a step, more
letters replace it. The buttons and dates add steps.

**Days are in UTC**, like on the page history and in the emails.

**The dates have no words such as "last week".** Nobody asked for them.

**The first load brings 100 rows too.** Nadia needed 32 clicks for row 641. It takes 7 now,
or a search.

**The Sites page keeps "Add a site" above the list.** With 111 websites the button would be
far down otherwise. The text says first what the page is for everybody.

**Known and left alone:** `GET /v1/captures` has no change summary, so the badge "Changed"
with its link to the comparison never shows in the list, although the code for it is there.
The page of the capture has the link.
