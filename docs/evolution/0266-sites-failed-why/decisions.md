# Decisions

- The history's button is "Capture again" once the page has a capture or an
  attempt, "Capture now" only when WRL has never tried it. The history API
  has no page state, and this matches the tree for every state that has a
  button there.
- An attempt shows its reason without the status word, or the status when
  there is no reason. Failed attempts get "Why?" to
  `/limits/#why-captures-fail`.
- With no version, the announcement is "No capture yet." plus how many
  attempts did not complete. "Did not complete" matches the section heading,
  since attempts can also be pending or quarantined.
- "Why?" for Partial goes to `/verification/#partial-captures`, for HTTP
  errors to `/verification/#captures-of-an-error-answer`.
- `sites_docsLink` opens "Why?" and the two Settings docs links in a new tab
  with the hidden "(opens in new tab)" text, as the header's Docs link does.
- The page states table in `sites.md` gets a Dashboard column with the
  badge texts, and links the two verification sections.
