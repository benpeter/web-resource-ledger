# Prompt

Cases, part 4 of 6 (2026-12-24): the shared page.

- `PUT /v1/cases/{caseId}/share` turns on a link, or changes whether notes
  show. `DELETE` turns it off. Off by default. A link that was turned off stays
  dead, and the next one has another address.
- `GET /v1/shared-cases/{token}` is the page, without an account, as HTML or
  JSON. It lives on the verify host, because a recipient who is signed in to WRL
  would get 404 for the bundles on the API host.
- It shows the case as it is now: name, finished captures with time, timestamp,
  verification link and bundle. Failed and running captures only as a number.
  Flagged ones as "Withheld", without a link.
- The description and the notes only when the owner ticked it. With notes off,
  the answer doesn't have the fields, so it doesn't say that there are any.
- No account name, email or ID. The link card has no case name, because chat
  tools keep a card after the link is gone.
- Never cached, `noindex`, no script. 60 requests a minute per IP address.
- The token is never logged.
- The dashboard gets the panel "Share".
- The operator needs a way to turn a link off after an abuse report.
