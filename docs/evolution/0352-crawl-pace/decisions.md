# Decisions

## What was wrong

The account that goes first and the crawl of it that goes first both came from the
number of the minute: `minute % accounts` and `minute % crawls of the account`. Three
ways to get no start at all follow from that:

1. **Two accounts with two runs each, one free slot a minute.** On even minutes the
   first account has its turn, and on even minutes its first run goes first. Its
   second run never starts. The test had 6, 0, 6 and 0 starts after 12 minutes. A
   schedule next to a crawl is the same case, and it is what a tester saw: no capture
   yet and four skipped starts.
2. **A slot that comes free every second minute.** It always finds the same account.
3. **More than 50 runs in one account.** A tick read the 50 oldest. The 51st waited
   until one of them was done.

And one run could take most of the slots: free slots were shared, but not the ones in
use. A site whose pages take minutes to capture keeps its slots, gets half of the
free ones as well, and fills them all in the end.

## In production too?

Yes, but it takes more. The first two cases need fewer free slots than accounts with
runs, so 20 slots have to be nearly full. The slow site needs only two accounts. It
hasn't happened: the production database had one crawl and no schedule on 2026-12-25,
and `crawl.backlog` was never logged.

## Who is next

The one with the fewest captures in progress, then the one that has waited longest
since its last start. The same rule for accounts and for the crawls of an account.

- A run that has just been created waits since then, not since forever. Otherwise the
  new runs of a schedule that is due every minute would always go before a crawl.
- Of two runs that wait since the same minute, the one that got no start in it goes
  first. Runs of schedules are created in the minute in which they can start.
- An account waits since its last start, also when that was a page of a run that has
  ended. Otherwise ten short schedules would count as an account that waited long.
- The last start is read from the captures of the crawl, which have an index by time.
  So there is no new column and no migration, and one row is read per run.

Not covered: two accounts crawl the same site, the site takes one page a minute or
less, and one of them has other crawls. The account with one crawl then gets the
page. Both get pages if the site takes more, and that is the normal case.

## No cap per account

A cap (for example 15 of 20 slots) would leave slots empty when only one account has
work. With the new order the next free slots go to a newcomer, which takes a minute.

## The time left

It was `now + what is left at the best pace`, so it moved with the clock. Now it
starts at the last start of the crawl and uses the pace of the last hour, unless the
account or the host is slower. Nothing in it depends on the time of the question, only
whether the time has passed. Then there is none.

The start page doesn't count for the pace. It is alone in the first minute because no
other page is known yet.

## Waiting

`waitingForOthers` is true when a page could start and none has for three minutes. A
site with a `Crawl-delay` gets that delay on top. Pages that wait for `robots.txt`
and pages over the page limit can't start, so they don't count. A field of its own
and no new status: `waiting` means that the captures of the month are used up, and
webhooks and filters use that.

## "100 waiting" in a crawl of 25 pages

WRL keeps the pages it found over the limit, so that a second crawl can take them.
The dashboard and MCP now say "19 waiting, 81 over the page limit". The API's
`counts.queued` stays as it is.
