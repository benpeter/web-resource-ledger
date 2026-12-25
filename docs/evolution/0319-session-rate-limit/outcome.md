# Outcome

Built 2026-12-25 on `fix/session-rate-limit`. Tests first (d81ef260), then the fix
(62e46cad).

## What works

- 12 capture pages and 3 visits to Settings within a minute, 24 requests, all
  answered 200 on a local Worker with its own rate limiters. Requests without a
  session from the same address got 429 from the 11th on, and the signed-in
  browser kept working.
- With the limit used up and no session, the dashboard says "Too many requests
  come from your network right now" and tries again after 60 seconds. With the
  network gone it came back by itself after 5 seconds at the same address.
- A failed sign-out says "You are still signed in", in the header and on the
  page with the terms. Both showed the sign-in form before, while the session
  was still open.
- The welcome page can load the first API key again after an error. It said "try
  refreshing", but a refresh doesn't come back to that page.

- The HTML part of a comparison names the error. After five comparisons in a
  minute it said "took too long".

## Which limits the dashboard uses

| Where | Requests | Limit | On 429 |
|---|---|---|---|
| Every page load | `GET /auth/session` | 60 a minute per session (was 10 per IP address) | waits and tries again |
| Captures | `GET /v1/captures`, one per 20 rows | 10 a minute per account, shared with capturing | message at the top, list stays empty or "Load more" stays on "Loading..." |
| Captures, schedule form, sites | `GET /v1/account/settings` | 60 a minute per session (was 10 per IP address) | the option shows no state |
| Settings, Billing, Notifications | up to three `GET /v1/account/...` | 60 a minute per session (was 10 per IP address) | "Could not load ..." |
| The same views, saving | `POST`, `PATCH`, `PUT`, `DELETE` | 10 a minute per IP address | the switch goes back, forms keep their text |
| The page of a capture | `GET /v1/captures/{id}` | none for a signed-in user | - |
| "Compare with another capture" | `GET /v1/captures`, one per 20 rows | 10 a minute per account, shared with capturing | "Could not load captures." |
| Comparison | two `GET /v1/captures/{id}/diff/{id}` | 10 a minute per account, shared with capturing | "Could not load diff (HTTP 429)."; the HTML part said it took too long, now it names the 429 |
| Capture form, chat export, starting a crawl | `POST` | 10 a minute per account | message at the form, the text stays |
| List of URLs | `POST /v1/captures/batch` | 10 URLs a minute per account | waits and goes on |
| Sites, crawls, cases, schedules | `GET` | none | - |

## Left as it is

- Listing and comparing captures use up the 10 captures a minute of the account.
  A user who presses "Load more" ten times or opens five comparisons can't
  capture a page in that minute. Phase 0317 changes the list; a limit of its own
  for reading would solve it at the root.
- `GET /v1/account/usage` with an API key still shares the 10 a minute per IP
  address with sign-in. A script that polls it can lock out the people behind
  the same address.
- Some errors in Settings and Billing (a switch that goes back, billing setup)
  are only announced to screen readers. On a 429 the banner at the top says it,
  on a 500 nothing on the screen does.

## Backlog changes

None. The three points above are in the report to the coordinator.
