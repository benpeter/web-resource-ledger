# Decisions

## `completedAt` is the time of a capture

Each capture has `created_at` (the request) and `completed_at` (WRL has made and
signed it). The verification page, the certificate, the case report and the page
list of a crawl give `completed_at`. The Sites pages, the page history, the
comparison, the CSV files, the change emails and MCP `get_page_history` gave
`created_at`. All of them give `completed_at` now.

The WACZ file has a third time, a moment before `completed_at`, taken when the
bundle is put together. No page shows it as the capture time, so it is left alone.

## New fields, and values that now fit their description

`createdAt` is the time of the request everywhere, as before. Page histories, the
`before` and `after` of the date question, and comparisons have `completedAt` next
to it.

`firstCaptureAt`, `lastCaptureAt`, `lastChangeAt`, `firstSeenAt`, `lastSeenAt` and
the `at` of a change are different. The docs called them "capture times" and "when
WRL made the capture", but they had the time of the request. They have the time of
the capture now, as described. The other way was to leave the wrong values in and
add six more fields beside them. Then the API would have two "last capture" times,
and everybody would have to find out which one matches the certificate.

## The date question goes by the capture time

`at=14:20` for a capture requested at 14:18 and made at 14:23 used to answer "the
last capture by 14:20 is this one". WRL had not seen the page by then. It is the
first capture after 14:20 now.

## `since` and `before` of the changes go by it too

They are compared with `at`, so they have to use the same time. It also closes a
gap: somebody who asks for changes "since my last call" missed a capture that was
requested before that call and finished after it.

## The versions keep their order

WRL compares each capture with the one requested before it, and stores the result.
The version numbers follow that order. Sorting them by the capture time would give
numbers that don't fit the stored comparisons. When a request waits and finishes
after a later one, the two rows of a history can be in the other order than their
times. "First seen", "last seen" and the date question look at the times, so they
are right in that case too.

## What still goes by the request

- The order and filters of the capture list (`created_after`, `sort`).
- What a site check compares with a sitemap's `lastmod`. A page can change while
  the request waits; the earlier time makes WRL capture once too often, never once
  too few.
- Usage per month, retention, and which captures belong to a weekly digest.
- The date in the name of a downloaded file.
