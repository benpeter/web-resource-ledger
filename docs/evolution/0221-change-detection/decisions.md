# Decisions

- Change detection runs for every completed capture, against the latest
  complete capture of the same URL in the same account (`host` index from
  0220). It used to run only for scheduled captures against the same
  schedule's previous capture.
- A text level decides what counts as a change for people: `pageText` drops
  comments and script, style, noscript and template elements, reads tags as
  spaces, decodes the common entities and numeric references, collapses
  whitespace. `text_hash` is `sha256:` + hex over UTF-8; a file capture hashes
  the file. The rule is documented so anyone can recompute it from the HTML in
  a signed bundle; a change of rule needs a new prefix.
- `changed` keeps its meaning (any artifact differs) for compatibility; the
  dashboard badges and the quick-compare link now follow `text.changed` when
  present. That is a visible change: captures with only a new script or header
  now show Unchanged.
- Change detection now runs before the `capture.complete` webhook in one
  `waitUntil`, so the webhook carries it. Before, both ran in parallel and the
  webhook usually went out without `changeDetection`.
- Older captures get their hash lazily, when a later capture is compared with
  them; no backfill job.
