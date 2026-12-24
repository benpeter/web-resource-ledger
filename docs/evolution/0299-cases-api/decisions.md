# Decisions

**One migration with the share columns.** A migration is applied by hand before
the merge, so `0036_cases.sql` has what all six parts need. The alternative was
a second migration for sharing, one more manual step for three empty columns.

**`ON DELETE CASCADE`.** No other table here uses it. `src/retention.js` and
`deleteTenantRows` delete captures and accounts. After a rollback to a Worker
that doesn't know cases, those deletes would fail on a foreign key. With the
cascade they work, and the purge of a single capture needs no code for cases.
`deleteTenantRows` still deletes both tables by name, so the list of what an
account deletion removes is complete in one place.

**`updated_at` without the capture's own changes.** It says when the owner last
worked on the case. If a finished capture changed it, the order of the list
would jump around while a batch runs.

**The case is checked before anything else happens.** An unknown `caseId`
answers 404 and a full case 409 before the URL is looked up, the quota is
charged or a capture row is written. A capture outside the case the caller named
would go unnoticed.

**The capture and its case item are one batch.** The insert reads the case and
the capture from their rows and compares their accounts, so it can't put a
capture into another account's case even if the check before it were wrong. If
the case is deleted between the check and the write, the capture is made
without a case.

**Capture IDs as one JSON parameter.** D1 allows 100 bound parameters, and a
call can name 500 captures. `json_each` reads them from one, in order, which
also gives the item numbers.

**Item numbers come from a counter on the case.** The highest number plus 1
would use the number of the last item again after it was taken out, and a quoted
"No. 7" would then mean another capture.

**The two limits are checked before the write, not in it.** Two calls at the
same moment can go past 500 captures by the size of the second one. The limit
keeps the page and the report usable, and nothing breaks a little above it.

**409 for the limits, with a schema of their own.** `limitType` says which
limit, as on the 429 answers, but no waiting frees a slot, so it isn't a 429.
`ProblemCaseLimit` in `openapi.yaml` has the two values.

**A note replaces the note of a capture that is in the case already.** `POST`
with one capture ID and a note does the same thing whether the capture was
there or not. Without a note, the note that is there stays.

**The privacy policy, the DPA and the retention page change in this part.** The
plan had the privacy page in the last one, but names and notes are stored from
the first request on.

**Session or key, as for sites.** The dashboard needs these routes, and so do
scripts. Reads need the `read` scope, writes `capture`. The routes are outside
the capture rate limit, because nothing is captured.
