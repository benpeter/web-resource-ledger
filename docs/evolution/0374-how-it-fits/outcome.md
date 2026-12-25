# Outcome

Five places where branches of the queue didn't fit together. None of them has reached a
customer: the queue was not merged yet.

- After a deletion WRL compares the capture that was compared with the deleted one, and
  passes over block pages, login forms and other window sizes. Deleting a capture without
  the page changes no other capture.
- A page whose screenshot has a blank part is in the change emails, the webhook
  `capture.changed` and the comparison of crawls again.
- `npx @w-r-l/verify` 0.10.0 says where the screenshot is blank, and has the places in
  `capture.quality.screenshotBlank`.
- The certification PDF of a capture without headers says that they were not recorded.
- A case that a schedule fills gets no block pages and no login forms, and doesn't get the
  same page again after one, or because somebody put a capture in a phone's window into it.
- `OPERATIONS.md` says which KV key to delete after a rollback behind phase 0338.

Red tests: 9ac136f9, 10 of the Worker and 3 of the verifier failed. They pass with the code
of this phase.

## Not done

- Results that are stored already are not computed again. Production has none from this queue.
- The case page doesn't say that a capture was left out because the site refused WRL. The
  runs of the schedule show it.

## Backlog changes

`docs/backlog.md` is frozen; no change there. Nothing new for the private backlog.
