# Prompt

The signed list of a crawl (2026-12-24, PR 7 of the schedules and crawls spec, sections
3.10, 5.1.5 and 5.2.8).

- A crawl that has ended gets a signed and timestamped list: its settings, robots.txt
  per host, the counts, each capture with its `bundleHash`, the failed pages and the
  pages left out with their reasons. Each capture proves one page. The list proves that
  they belong together and what is missing.
- `GET /v1/crawls/{id}/manifest`, a verification page at `/v1/verify/crl_...`, both
  public to anyone who has the id. Webhook event `crawl.complete`. Links in the
  dashboard and in the email.
- Reuse `src/sign-datapackage.js` and the way of `src/case-report.js`, which sign and
  timestamp ZIPs already. Say in the hand-off what `@w-r-l/verify` has to learn. Don't
  change its version, another agent prepares 0.8.0.
- Tests first: the same crawl gives the same hash; a changed entry fails; a capture
  whose hash differs fails "Captures match the list"; 409 while the crawl runs; 10,000
  entries stay below the CPU limit; the webhook goes out once, after the list is stored.
