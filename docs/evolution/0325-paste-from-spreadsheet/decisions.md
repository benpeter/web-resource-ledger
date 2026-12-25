# Decisions

- **The cause is the URL parser.** `new URL()` drops tabs, so
  `https://example.com/a<tab>note` became `https://example.com/anote`. A space becomes `%20`.
  Both look like valid addresses afterwards, so the line has to be read before it is parsed.
- **An address with `https://` wins over a cell that only looks like a host name**, wherever it
  is in the row. A row number, a file name or an email address in front of it doesn't matter.
- **Column titles are named, not guessed.** A row without an address is in the list of lines
  that were left out, as before.
- **The notes go through `PATCH /v1/cases/{caseId}/captures/{captureId}`** after each batch was
  accepted. A `note` field in the batch request would have been one request less, but also a
  new part of the API that nobody asked for. A note that can't be saved is reported with the
  API's reason, and the capture goes on.
- **A space is a question with two answers.** It can belong to the address or start a remark,
  and WRL can't tell. The harmless answer has the focus. The field for one address says what to
  do instead of asking, because the address is right there.
- **The forms for crawls and schedules read rows the same way**, because they had the same
  fault. They have no notes and ask no question about spaces.
- **The table is in the function.** The dashboard has the source of `knownSite()` in its page, so
  the function can use nothing from outside. `siteNote()` stays the text for the API and MCP.
- **Only what the audit of December 2026 measured is in the table**, the same rows as in
  `site/content/limits.md`. Hosts such as `developers.facebook.com` get no note.
- **Batches still get no `siteNote`** over the API (decision of phase 0306). The dashboard knows
  it before it sends the list.
- **"Use the other address" changes the list, not the request.** The user sees the new address
  before anything is captured.
