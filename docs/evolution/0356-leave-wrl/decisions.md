# Decisions

- **The API keys keep working for 30 days, for reading.** They can't capture, because that check is
  about the account and not about the key. The 30 days are there for the download, and a script
  with a key is the way to do it for a big account. A revoked key also can't be brought back, so
  "Keep account" would give back an account whose integrations are all broken. Who worries about a
  key revokes it in Settings. They go with the account on day 30.
- **Signing in doesn't take the deletion back by itself.** People also sign in to download their
  data. So a notice on every page says the date and has the button "Keep account".
- **The hourly job deletes the account.** Until now an operator had to come back on day 30 and run
  four steps by hand, and nothing reminded them. The job runs the same steps, and the operator's
  route calls the same function.
- **One way to delete a capture, here too.** The operator's route deleted the files that the rows
  name, all in one call. An attempt that failed can have left a file that no row names, and an
  account with tens of thousands of captures would not fit into one call. `deleteCapture` in
  `src/retention.js` finds such files. A run takes up to 1,000 captures, 4,000 requests to D1 and
  R2 of the 10,000 that Cloudflare allows, and the next run goes on.
- **The row of the account goes after everything that can fail.** It has the date of the request
  and the ID of the customer at Stripe, so a run that stops finds the rest an hour later.
- **The customer at Stripe is deleted by the job.** `DELETE /v1/customers/{id}` also ends the
  subscription. The operator did it by hand in Stripe's dashboard. With the job nobody would know
  the ID any more: the row is gone, and logs are kept for two days. The usage of the last month is
  on an invoice by then, because the account has made no captures for 30 days. In a month with 31
  days, captures of its first day can stay without an invoice if the owner asked on that day.
- **From day 30 on the account can't be kept (409).** The job may have deleted a part of it.
- **The name to type** is what the dashboard shows at the top: the GitHub username or the sign-in
  address. Upper and lower case don't matter. The ID of the account would be harder to type and
  says nothing to its owner.
- **The email goes to the sign-in address**, or to the verified address for notifications after a
  GitHub sign-in. It has no "Unsubscribe", since nobody should miss it. An address that isn't
  verified gets nothing. A second email says when it is done, as the DPA promises.
- **Session only.** A key that leaks must not be able to delete the account. The download has no
  API route either: a script has `GET /v1/captures`, and the signed files are public.
- **The same ZIP files as for a case**, up to 500 MB with an exact length, and up to 500 captures
  each. `src/case-export.js` writes both. The address of a part names its first and last capture
  instead of numbers, so a capture that is deleted between two downloads can't move another one
  out of all parts.
- **The JSON has more than the CSV**: the cases with descriptions and notes, and the file records.
  A table can't hold them without repeating lines. Schedules, webhooks and settings aren't in it:
  they are of no use without WRL.
- **The edge cache is emptied as a whole**, as the operator did. The pages of all captures would be
  thousands of single addresses.
