# Prompt

Evolution number 0374, one phase, one PR, branch fix/how-it-fits. No migration expected. Base: origin/fix/said-once (tip of the queue).

A read-only review of all queued branches together found these. The reviewer only read code, so confirm each one yourself with a red test before you change anything. If one is wrong, say so with evidence and leave the code alone.

1. **Page history after a deletion** (src/change-detection.js, compareNext, called from src/index.js). After an owner deletes a capture, WRL compares "the next capture by time" again, even if that one is a 403, a login form or of another window size. The capture that really was compared with the deleted one keeps its old result, so the history can say that a changed page kept the same text. Example: Z (text 1), A (text 2), B (403), C (text 2, compared with A, no change). Delete A: C must be compared with Z and be a change. Idea: use windowSql() and showsPageSql() as detectChange does, and do nothing when the deleted capture didn't show the page.
2. **A blank stretch in a screenshot switches off change reports** (src/capture.js where `partial` is set, src/change-notifications.js, src/crawl-compare.js). Captures with `render.screenshotBlank` are partial, and partial ones are left out of change emails, webhooks and the comparison of crawls because their text "may be cut off". Here the text is complete. One shared condition for "the text may be cut off": partial, unless screenshotBlank is the only reason (partialBecauseBlank() in src/capture-warnings.js knows it). Look at every use of render_quality in SQL. Reuse (src/reuse.js, findRecentCapture) may stay as it is: a picture with a blank part is a reason to capture again.
3. **@w-r-l/verify gives a wrong reason for the same captures** (packages/verify/lib/format.js captureQualityNotes, lib/verify.js readCaptureQuality): "the page had not finished loading". Say what the verification page says. Version stays 0.10.0 (not released yet); its changelog gets a line.
4. **The certificate names headers that were never recorded** (src/certificate.js, src/page-response.js headersFetchedSeparately): without a headers artifact it says WRL recorded the headers the browser received. It has to say that they were not recorded for this capture.
5. **A watched case collects block pages, and then the unchanged page again** (src/db.js findWatchedCase, src/cases.js). Compare only with captures in the case that show the page and have the same window. A refused capture itself doesn't go into the case; decide with the docs text on schedules and cases, and change that sentence if needed.

Also write into docs (docs/INTERNALS.md, where deploys and rollbacks are described, or the nearest place): after a rollback behind phase 0338 and a new deploy, the KV key `backfill:search-text` has to be deleted, otherwise captures made in between are never found by words on the page.

A test per point, in the files where the neighbours of that behaviour are tested.
