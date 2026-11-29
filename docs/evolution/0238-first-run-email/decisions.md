# Decisions

- A first run is a check with its own cap (`maxCaptures`, PR 17), which is how
  Add a site starts one. Such a check stores `sites.run_report` = {at, ids} of
  the captures it started (migration 0029).
- The minute cron looks at up to 10 reports a tick: when none of the captures
  is pending, or 24 hours after the run started, it sends one email and drops
  the report. With the switch off the report is dropped too.
- Counts are by capture status: complete, failed, and still pending after 24
  hours ("had not finished"). Failed pages show under Needs attention, so the
  email points there.
- New notification type `site_first_run`, on by default, listed under
  Summaries on the Notifications page.
- A first run that also left pages out still sends Site check problems, as
  before; the two say different things.
