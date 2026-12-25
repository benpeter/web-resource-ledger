# Prompt

> PR 3: `feat/case-many` (0324): work on many captures at once
>
> - "Add all captures to a case" on the page of a site and of a crawl, and tick boxes in the
>   captures list. The API takes a host only with `createdAfter`: find out why, and make the date
>   optional if there is no good reason.
> - "Capture all again" on a case. The new captures go into the same case next to the old ones
>   ("2nd capture of item 4"), and the cost is named before.
> - "Watch these pages" on a case opens the schedule form with the addresses of the case, and the
>   schedule puts its captures into the case. Schedules first, crawls ([wrl-backlog#116](https://github.com/benpeter/wrl-backlog/issues/116)) only if it
>   is the same few lines. Decide what happens at 500 captures and write it down.
> - "Download CSV" and "Copy list" on the case without the ZIP: item, title, address, final
>   address, HTTP status, warnings, time, place, verification link, and the note if ticked.

People in the tests opened captures one by one to put 20 or 40 of them into a case, and had to
download all bundles to get a list.
