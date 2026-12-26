# Outcome

Built 2026-12-26 on `fix/court-forms`, based on `main` at `cb216b42`. Tests first, then
the fix. No migration.

- The PDF for the person who ordered the capture is a declaration under 28 U.S.C. 1746. It
  says it is not a certification under Rule 902(13). The signer compares the capture with
  the page in their own browser.
- The PDF for a qualified person is a certification for Rules 902(13) and 902(14), with
  room for training, tests, reasons and errors.
- "READ THIS FIRST" is a page of its own that isn't filed.
- Attachment A says what WRL does to a page: the high window, the changed image tags, the
  browser it names itself as, and who can change WRL's software and reach its files. It has
  the browser version, WRL's version and the full public key.
- The dashboard, `openapi.yaml` and the MCP tool `get_certificate` describe the two forms
  as what they are.

## Looked at

Both PDFs for nine captures, page by page as pictures: one ordered, one partial, a
scheduled one, one of a crawl, one from March without a timestamp, the oldest one, one
where the address answered with a file, one with a 403, a cookie banner, a popup, a
scrolling box and a qualified timestamp, and one whose file can't be read. Six of them are
real records and files from production. The scheduled one, the one with the 403 and the
unreadable one are the first with changed records.

## Surprises

- The first version broke pages between a question and its empty lines, and in the middle
  of a sentence. One capture got a last page with a single line on it. A test now moves the
  page break through both forms.
- A schedule, crawl or site capture still read "The person who orders a capture chooses the
  address" in Attachment A. The tests looked at paragraph 2 only.

## Not checked

- No licensed attorney has read the forms. See [decisions.md](decisions.md#who-read-the-forms).
- "A header that Cloudflare adds says that it is automated" is what Cloudflare's
  documentation of Browser Rendering says. Nobody measured it for WRL.
- What a printer does with the PDFs. All lines are inside the area that letter and A4 share.

## Backlog changes

None.
