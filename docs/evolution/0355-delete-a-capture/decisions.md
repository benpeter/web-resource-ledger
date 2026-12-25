# Decisions

- **A table of its own for what stays** (`deleted_captures`, migration 0045), and the row in
  `captures` goes. The other way was a state "deleted" in `captures`. Then the queries that read
  captures, in 88 places of `src/` (lists, search, sites, cases, crawls, exports), would have to
  leave these rows out, and one that forgets it shows a deleted capture. The status column also
  has a CHECK that allows three values, and SQLite can't change one without copying the table.
- **The address of the page isn't kept, also not for the owner.** It is personal data when it has
  a name or a token in it, and that is one of the reasons people gave for deleting. "We keep it,
  but only you see it" isn't a deletion. So a deleted capture isn't in the owner's list either:
  a row without an address would tell nobody anything. Who has the ID gets what stays.
- **The hashes stay.** Two people can have a copy of the signed file. The manifest hash and the
  SHA-256 of the file show that it is the one WRL made. A hash of a whole bundle can't be guessed
  back to a page. The hash of the page's text isn't kept: a short text could be guessed.
- **HTTP 410 at every address the capture had**, for people as a page without a script. An
  account that isn't the owner gets its 404 as before.
- **One way to delete.** `deleteCapture` in `src/retention.js` does it for the retention jobs, for
  the operator and now for the owner. It learned two things for all of them: the passages of the
  page in reported changes go too, and so does a file that an earlier attempt left in storage.
- **The signed list of a crawl is made again.** It is public and has the address of each page.
  Leaving it would leave the address where everybody can read it. The page leaves `crawl_pages`,
  the stored list goes at once, and the tick signs a new one, which has the capture under
  `deleted` with its hashes. So the list doesn't hide that something is missing. `counts` stays,
  because it says how the crawl went. Rows of the same page under another address go too.
- **A start address becomes `https://host/[deleted]`.** The list and its page say where a crawl
  started, and need a host for the title. Writing the start page instead would not be true.
- **A crawl that runs has to end first (409).** It would find the page again through the next link.
  Cancelling it is one request.
- **A quarantined capture answers 409.** The operator needs its record for a complaint, and the
  retention job deletes it after 90 days.
- **The next capture of the page is compared again**, with the one before the deleted one. It had
  "no change" against the capture that is gone, which would now be wrong against the one before.
  When the page is crawled again by a schedule, the next run can report it as a new page, because
  the run before no longer has it. That is right: the account said it doesn't want that record.
- **The usage of the month stays.** The capture was made, and its cost with it.
- **204 without a body**, as for file records and cases. Who wants what stays asks for the capture.
- **A verification page in the cache is never served**, because the Worker looks for the capture
  before it looks into the cache. The purge takes the copy away. If it fails, that is logged, and
  the copy expires within a day.
- **The terms** said captures are stored "indefinitely unless removed by the operator". They now
  name the user too. That takes nothing from anybody, so the terms keep their date.
- **No MCP tool**, as asked. The docs of the MCP server say why.
- **Found in the review before the release:** a capture deleted while the minute tick was reading
  the crawl's pages stayed in the new signed list. The tick counted the deletions after it had read
  the pages. It counts them in the statement that reads the crawl now. The list was also sent as
  unchangeable for a year, which isn't so any more: browsers keep it for five minutes. A path limit
  such as `/people/jane-doe/` becomes `/[deleted]` when no page below it is left in the list.
