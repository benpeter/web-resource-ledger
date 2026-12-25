# Prompt

Five of the people who tested WRL in December wanted to delete one capture and couldn't: a
leaked address, a page with a stranger's photo, a request for erasure. It took an email to the
owner of WRL.

- `DELETE /v1/captures/{id}` with a key that may capture, and "Delete" on the page of a
  capture, with a clear question before it: what goes (picture, HTML, text, the signed file),
  that it can't be undone, that it is in N cases, and that a link sent to others stops working.
- What stays: ID, hashes, time of the capture and "deleted by its owner on <date>". The public
  page says just that, with HTTP 410, so nobody can take a deleted capture for one that never
  was, and nobody can quietly swap evidence. The address of the page may be personal data
  itself: it isn't on the public page any more. Decide whether it stays in the owner's list.
- Everything that holds a copy: the files, the search index, the change history, cases and
  their reports, crawl pages, cached public pages. Use the deletion that `src/retention.js`
  has, no second one.
- Usage and billing of the month don't change. A quarantined capture can't be deleted by its
  owner.
- The tenant is in every query, and another account gets a 404.
- No MCP tool: an agent shouldn't delete evidence.
