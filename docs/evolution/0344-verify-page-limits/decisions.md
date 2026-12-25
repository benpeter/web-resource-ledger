# Decisions

- **"Verified: unchanged since 23 October 2026, 07:57 UTC."** The expert proposed "Record
  unchanged" instead of "Verified". The word stays, because the end-to-end test, the landing
  page, link previews and the command line use it. With the rest of the line it is true for
  an error page as well.
- **The time is the authority's when its timestamp passed the check, otherwise that of the
  signature.** In that case the next paragraph says that it is from WRL's own clock.
- **The server writes the first lines.** They are there at once, and without JavaScript. The
  page and its data are cached apart for a day, so the script turns the lines to "Verification
  Failed" when the data it loads says so. Both come from the same function.
- **The file check is in, because it stayed small**: one block of HTML and about 35 lines of
  script. The browser reads the file and hashes it with `crypto.subtle`. The policy of the page
  did not change: `connect-src 'self'` and `form-action 'self'` already stop it from sending the
  file to another host, and the field is in no form.
- **300 MB at most.** `crypto.subtle` needs the whole file in memory. Above that the page names
  the commands.
- **It compares only the WACZ file.** A screenshot or a certificate PDF that somebody was
  given is not that file, and the text says so.
- **The key ID on the page comes from the record**, not from the file, as in the check itself.
- **The court case in the docs is told as Händlerbund reports it.** The judgment was not read.
