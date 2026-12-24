# Decisions: flexible schedules

The accepted spec set the limits and the texts. These are the decisions made while building it.

## At most 100 host lookups per list

One lookup per host is enough for a list on one site. A list of 10,000 URLs on 10,000 hosts would still need 20,000 DNS requests, and a Worker may make 10,000 requests per call. So the check looks up the first 100 hosts. The form of every URL is checked, and a private IP address in any URL refuses the list. The queue consumer resolves each host again right before the capture, so an address that slips through here isn't captured.

## The estimate route takes a count

The form asks for a new estimate each time a field changes. Sending 10,000 URLs for that would be up to 1 MB per keystroke. `urlCount` replaces the list. The route makes no lookups, needs only the `read` scope and has its own limit of 60 requests a minute, so it doesn't use up captures.

## Counting runs without stepping through them

Croner takes 3.4 s to step through the 43,200 runs of `* * * * *`. All days that match a cron expression have the same times in UTC. So the code asks about 24 hours and 60 minutes of one day and about 31 days. The tests compare the result with stepping through all runs.

## Runs that can't happen aren't counted

100 pages every 5 minutes can't work, because a run takes 10 minutes. The scheduler skips such a start. The estimate leaves it out as well and says so in `notes`, otherwise the cost would be twice what WRL charges.

## Two presses when the amount is new

The button names the amount, for example "Create schedule, about €140.00 a month". If someone presses it before the estimate has arrived, the first press only fetches the estimate and shows the amount. The second press saves. So nobody saves a schedule with a cost they haven't seen.

## `max_cost_eur` only when there is something to agree to

An account without a payment method is never charged, so MCP doesn't ask. When a schedule is changed, MCP asks only if the change makes it more expensive.

## MCP takes about 2,500 URLs in a call

The limit of 256 KB for an MCP request stays. The limit for the number of elements in a tool call went from 1,000 to 5,000. Without it, a call with 120,000 wrong elements made the validator write over 100 MB of error text. The tool description points to the REST API for longer lists.

## The list of schedules has the first 100 URLs of each

With 10,000 URLs in each schedule, `GET /v1/schedules` could be many megabytes. It returns the first 100 and `urlCount`. `GET /v1/schedules/{id}` returns all of them, and the edit form loads the list from there. Schedules saved before this phase have at most 100 URLs, so their answers don't change.

## Accounts take turns when many schedules are due

Without a limit on schedules, one account could fill a whole tick with due schedules and make the others wait. `getDueSchedules` now takes one schedule per account in turn, and it doesn't read the URLs.

## The comparison text says less than the spec

The spec has "AI-powered surveillance" and "compliance dashboards" for PageFreezer and MirrorWeb. Their website archiving pages, read on 2026-12-24, don't say that any more. Both name retention rules and exports for audits, so the text says that. The date above the comparison table stays, because only this one entry was checked again.

## Crawl rows are missing from the limits page

The spec puts schedules and crawls in one table. There is no crawl to start yet, so the table has only schedules. The crawler phase adds its rows.
