# Outcome

Built 2026-12-24 on `feat/change-emails`, on top of `feat/change-notifications`
(phase 0310). Tests first (c9f2e78a), then the emails and the MCP tool
(c17ff13d), the dashboard (cdb6c46a) and the docs (54a990e3).

## What works

- `src/change-emails.js` runs in the minute cron and sends the emails: as it
  happens (one per run, at most one an hour per setting) or once a day at
  07:00 UTC. `src/email/templates/page-changes.js` has the texts of the spec as
  HTML and as text.
- `email` with `off`, `daily` or `immediate` in `/v1/change-notifications` and
  in `changeNotifications` of schedules. `emailBlocked` says why no emails go
  out.
- The dashboard has the choice in the schedule form, the site settings and the
  history of a page, "watch this page" next to a capture, and a list of all
  settings on the Notifications page.
- MCP tool `set_change_notifications`, `change_emails` in `create_schedule` and
  `update_schedule`.
- The switch "Page changes" and the unsubscribe link stop all of these emails
  and keep the settings.
- Docs page "Change Notifications", privacy policy, landing page question.

No migration. Migration 0035 of phase 0310 already has the columns `email`,
`last_email_at`, `emailed_at` and `notify_page_changes`.

## What was tested

- `test/page-change-emails.test.js`: 25 cases on real D1, among them two crons
  at the same time, a run with 25 changed pages, two runs within an hour, one
  click on Unsubscribe, and an address that is not verified.
- The dashboard in Chromium at 1280 and 390 px against the Worker running
  locally with its own D1: turning emails on for a schedule, a site (with the
  keyboard only) and a page, muting, unmuting, going back to the setting of the
  site, the list, the notes when emails are blocked, and the way from a capture
  over "watch this page" to a new schedule.
- The emails in Chromium at 700 and 390 px.

Not tested: a deployed Worker, an email sent through Resend, and how mail
programs other than a browser show it.

## Found on the way

- All emails lost their styles after the first quoted font name: the double
  quotes in `fontSans` ended the `style` attribute. Text fell back to another
  typeface, and button labels were dark on dark. Fixed in a commit of its own
  (411bebe0) with a test, so it can go live first.
- The edit link of a setting for a page without captures led to an error page
  where it couldn't be removed.

## What PR 8 of the spec has to add

New and gone pages of a scheduled crawl. PR 8 writes `crawl_pages.change` and
`crawls.compared`, which exist since migration 0031. For the emails it adds:

- a column `crawls.notified_at`, because a run with a new page and no changed
  text has no row in `change_events` that could be marked
- in `dueWatches` and `dueAccounts`: ended runs of a watched schedule with new
  or gone pages and without `notified_at`
- in `sectionsOf`: `added` and `gone` for the section of the schedule
- in the template: the parts "New pages" and "Gone", and the subject
  `{name}: 4 changed, 2 new, 1 gone`
- the case 9 of the spec's tests: a run with one new page and no changed text
  sends one email

## Backlog changes

None. The backlog had no item for change emails, and nothing was deferred that
isn't in the spec already (PR 8, PR 6 and the counts for the operator report in
PR 11).
