# Prompt

Emails about page changes, and the interface for change notifications
(2026-12-24), PR 10 of the spec for schedules, crawls and change notifications.
Stacked on phase 0310.

- `sendChangeEmails` in the minute cron: as it happens (one email per run, at
  most one an hour per setting) or once a day at 07:00 UTC.
- The email texts A, B and C of the spec, section 4.7, as HTML and as text.
- The switch "Page changes" and a list of all settings on the Notifications
  page, the choice in the schedule form, on the site and in the history of a
  page, the links "watch this page". No new entry in the navigation.
- The MCP tool `set_change_notifications`, `change_emails` in `create_schedule`
  and `update_schedule`.
- The docs page "Change Notifications", the privacy text, the landing page.
- Off by default: nothing is sent until the user turns it on. One click stops
  all of it: the unsubscribe link and the switch on the Notifications page.
- Emails about new and gone pages of scheduled crawls come with PR 8 of the
  spec. The sender is shaped so that adding them is small, without unused
  columns or code.
- The email "crawl finished" belongs to PR 6 of the spec.
