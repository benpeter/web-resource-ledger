# Outcome

An owner leaves WRL without writing to anybody, and takes everything along.

- **Delete account** in Settings says what happens, wants the name of the account typed, and
  starts 30 days. The account makes no new captures from then on. A notice on every page has the
  date and **Keep account**. An email has the date too.
- The hourly job deletes the accounts whose 30 days are over: captures with their files, the
  customer at Stripe, the rows, the cached pages. A second email says when it is done. The
  operator's route calls the same function.
- **Download everything** in Settings: a list as CSV, a list with cases, notes and file records as
  JSON, and all signed files in ZIP files of up to 500 captures and 500 MB. All of it is sent as
  it is read.
- Emails that can't be unsubscribed from no longer have the header `List-Unsubscribe: <undefined>`.

Red tests: 65115d0d, 12 failed and 2 files that could not load. They pass with the code of this phase.
No migration: `tenants.deletion_requested_at` is there since 0019.

## Surprises

- The page on retention promised the deletion on day 30, but nothing in WRL did it or reminded the
  operator. On 2026-12-25 production had no pending request, so the first run of the job there
  deletes nothing.
- The operator's route deleted the files that the rows name. Files of attempts that failed stayed.
- The screenshots at 390 px showed that the header, which stays at the top, covered the notice when
  it got the focus: after "Keep account" nothing of it was left to see. The scripted check had
  passed, because the text was in the page. The notice now stops below the header.

## Not done

- Schedules, webhooks and the settings of sites are not in the download.
- The signed lists of crawls are not in it either. Each is on the page of its crawl.
- `DELETE /v1/customers/{id}` was tested with a stand-in for Stripe, not against Stripe.

## Backlog changes

`docs/backlog.md` is frozen; no change there. Nothing new for the private backlog.
