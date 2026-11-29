# Decisions

- The digest part covers sites with settings only (at most 10 per account),
  not every host the account captured once.
- "Need attention" counts pages whose latest capture in the period failed;
  "new" counts pages whose first capture of all falls in the period.
- "Site check problems" goes out when a check left pages out (the cap per check
  or the quota) or after the third check in a row that could not read the
  sitemap. `sites.sitemap_failures` counts those checks and a check that reads
  the sitemap resets it.
- Once a month per site: the existing monthly dedup with
  `dedupKey site_check_problems:<host>`.
- On by default, like the other notifications; it reaches only accounts with a
  verified address and a site with settings.
- The first-run email from the UX spec ("298 of 312 pages captured") is left
  for later: it needs a record of when a background run is done.
