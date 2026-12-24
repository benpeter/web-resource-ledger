# Prompt

Change notifications: rules, API and webhook (2026-12-24), PR 9 of the spec for
schedules, crawls and change notifications.

- `migrations/0035_change_notifications.sql`: the tables `change_watches` and
  `change_events` and the account switch `notify_page_changes`, complete from
  the start. PR 10 (phase 0311) sends the emails and brings the dashboard and
  the MCP tool.
- What counts as a change: another text, a page that answers with an error now,
  a page that is back. Not: other scripts, headers or pictures, a first
  capture, a partial or a failed one.
- A capture is compared with the version that was reported last, so small
  steps add up.
- Settings for a schedule, a site or a page: smallest change in words, ignore
  numbers, ignore parts of the page by CSS selector, mute a page. The most
  specific one applies.
- Routes `/v1/change-notifications`, `changeNotifications` in schedules and the
  webhook event `capture.changed`, which needs no setting.
- Change events are deleted after 90 days, except the newest one of each page,
  because the next capture is compared with it. Account and schedule deletion
  know the new tables.
- Nothing is sent until the user turns it on. Subscribing a webhook to the
  event is such a choice.
- New and gone pages of scheduled crawls come with PR 8 of the spec.
