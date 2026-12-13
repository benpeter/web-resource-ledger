# Decisions

- **Where it runs: the Worker's Monday cron, not a GitHub Actions job.** The
  numbers are in D1, and the deploy token has no D1 rights (OPERATIONS.md,
  Database Migrations). The Worker already has the `DB` binding, the Resend key
  and the `0 9 * * MON` cron, so the report is one more job there
  (`src/operator-report.js`, called from `scheduled()` next to the retention
  jobs). No new cron, binding or secret.
- **Opt-in by `OPERATOR_REPORT_EMAIL`.** Production sets it in `wrangler.toml`
  `[vars]`; staging has none and sends nothing. Same address as the deploy
  failure email.
- **Sent directly through Resend, not through `EMAIL_QUEUE`.** The queue path
  is built for tenant mail (preferences, unsubscribe links, dedup per tenant
  and period). The report is one mail to the operator once a week; the cron
  already runs once, so no dedup is needed.
- **Plain text.** One reader, read in a mail client; no template.
- **Active user = a tenant with at least one capture created in the week**,
  on demand or scheduled. Logins can't be counted: `purgeExpiredSignIns`
  deletes expired sessions and `email_users.last_login_at` only has the last
  login. API calls aren't counted either: `usage_counters.api_call_count` is
  per billing period, not per week.
- **"More than 5 captures" counts a signup's captures since signing up** (up to
  the end of the week), not only the week's. Most signups capture within the
  first hour, so the two agree; a signup from Monday morning who captures on
  day 8 is the only difference.
- **The internal tenants are left out of every number** (`ANALYTICS_EXCLUDE_TENANTS`,
  now read through `analyticsExcludedTenants`): the founder's hourly
  self-captures would be most of the "captures" and "active users" otherwise.
  The mail names who was left out.
- **The week before in brackets.** One more `periodStats` call; a single week's
  number alone says little with 41 tenants in total.
- **Problems are what D1 can tell:** the five most frequent failure reasons of
  the week, tenants whose billing isn't `active`, quarantined captures, sites
  whose sitemap or ownership check keeps failing, schedules whose last capture
  failed. Not included: Worker errors and alert-rule hits (Coralogix keeps
  about 36 hours, and the alert rules already mail), and deploy failures
  (`deploy-failure-email.yml`).
- **A failed build still sends a mail** ("WRL weekly report failed", with the
  error), so a Monday without any mail means the cron or Resend is down. A
  refused Resend call is logged as `email.operator_report_error` (`reason`
  `send_failed`); a missing key as `no_api_key`.
- **No CHANGELOG entry.** The changelog is for API users; this changes nothing
  they can see.
