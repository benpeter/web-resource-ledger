# Decisions

## The date is optional with a host

`createdAfter` was required because an end alone would take everything an account captured before
it. That reason doesn't hold for a host: "all captures of this website" is what the button says.
So `host` or `createdAfter` is enough, and `createdBefore` alone is still refused.

## What happens at 500 captures

A case holds 500 captures, because its page, report and export read them all. Each way in has the
rule that surprises least:

| Way in | Rule |
|---|---|
| Adding captures you have | All or none. The answer says how many the case has and how many were asked for |
| A crawl | Refused before it starts when its page limit is over the room left, also in the estimate |
| A schedule | Can't be saved with a full case. When the case fills up later, it gets no more and the schedule goes on. The page of the case says so, and the log has `case.full` |

A schedule has no end, so there is no number to refuse. Stopping it would lose captures, and
dropping the oldest item would change what "item 12" in a letter means.

The insert itself checks the count, so two pages that finish at the same time can't make 501.

## A schedule adds only changes

A daily schedule for 20 pages would fill a case in 25 days with copies. So the first capture of a
page goes in, and then each one whose text differs from the newest finished capture of the address
in the case. `text_changed` of a capture compares with the capture before in the account, which can
be one outside the case, so it isn't used here. Failed captures stay out for the same reason: a
site that is down for a week says nothing new each day.

A capture without a text hash goes in. One too many can be taken out, and a missing one can't be
noticed.

## A crawl adds every page

The user chose the pages of a crawl once, so all go in when they start, like the captures of a
form. A failed page is an item with its reason.

## Crawls came along

The run of a schedule is a row in `crawls`, so `case_id` had to be there anyway. The rest is one
allowed field, one check and one statement. "Capture all again" needs it too: it is a crawl of a
list of addresses into the case, with the pace, the estimate and the waiting for free captures that
crawls have.

## Migration 0038

`case_id` on `schedules` and `crawls`, NULL for all rows there are. The code before it runs with it.
It has to be applied before the merge.

## The list is made in the browser

The case page has all it needs. The columns have the names of `captures.csv` in the export, without
the hashes. A title or a note that starts like a formula gets an apostrophe in front.

## Built on phase 0323

The branch starts at `feat/case-exhibits`, because both add buttons to the same row of the case.

## Left out

- A choice of new captures by "since the last report" and similar filters.
- The case in `GET /v1/captures` for each capture of the list.
