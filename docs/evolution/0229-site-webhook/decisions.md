# Decisions

- One event per check, sent to the account's active webhooks that list
  `site.check_complete`, also when the sitemap could not be read (`error`).
- The payload carries counts and a link to the site, not the page lists:
  `GET /v1/sites/{host}` has `lastCheck` with the left-out pages and reasons.
- The queue message has `captureId: null`; the consumer uses it for logs only.
- Redeliver stays for capture events.
