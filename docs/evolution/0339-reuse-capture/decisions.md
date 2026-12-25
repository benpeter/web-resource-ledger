# Decisions

- **`reuseWithin` in seconds, 1 to 3600.** The brief names the last hour, so that is the most. Off
  unless a call asks for it: a second capture of a page is often wanted.
- **A capture that still runs counts.** A retry comes seconds after the first call.
- **Only a good capture counts**: the whole page, no error answer, not withheld. Somebody who
  repeats a call after a 503 wants another try.
- **The viewport has to be the same, and a qualified timestamp has to be there when the call asks
  for one.** So a call with `qualifiedTimestamp: true` doesn't take one that still runs. The
  account setting for qualified timestamps isn't compared: the captures of the last hour were made
  with it.
- **The viewport of a call is stored with the pending capture.** Before, it was known only when the
  capture was done. It is in the column that the finished capture fills anyway, so there is no
  migration.
- **200 instead of 202, with `reused`.** `id` and `statusUrl` are as in a new answer, so a client
  that polls works unchanged.
- **It counts toward the limit a minute, not toward the quota.** The checks run in the order they
  had. With no captures left the answer is still 429.
- **Not in batches.** Quota and pace of a batch are counted for all URLs before any is looked at.
- **Two calls at the same moment can still make two captures.** Nothing locks the address. A retry
  after an answer or a timeout is covered.
