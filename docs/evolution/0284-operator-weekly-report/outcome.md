# Outcome

Every Monday at 09:00 UTC the production Worker mails bp@ben-peter.com a text
report for the seven days before: new signups (how many have a capture, how
many more than 5, one line each), active users, captures (complete, failed,
pending, on demand, scheduled), and problems, each with the week before in
brackets. Subject example:
`WRL week of 2026-12-07: 3 signups, 2 active users, 11 captures, no problems`.

- `src/operator-report.js`: `collectOperatorReport`, `renderOperatorReport`,
  `sendOperatorReport`; wired into `scheduled()` for `WEEKLY_CRON`.
- `src/analytics.js`: `analyticsExcludedTenants` (the list `isAnalyticsExcluded`
  already read).
- `wrangler.toml`: `OPERATOR_REPORT_EMAIL` in production `[vars]`.
- `OPERATIONS.md` (Monitoring), `docs/INTERNALS.md` (variables, cron table),
  `docs/operations/coralogix-events.md` (`email.operator_report_sent`,
  `email.operator_report_error`).
- `test/operator-report.test.js`: 13 tests on D1 data, the exclusions, the
  Resend call and the cron.

No migration, no new secret, no new binding.

## Backlog changes

None. The report is built; nothing was deferred. Ideas left out on purpose
(per-week trend charts, logins as an activity measure, an on-demand trigger)
wait for a reason.
