# Decisions

**The headers are those of the main frame's last response**, the one the stored
HTML belongs to. The renderer already kept that response for the HTTP status. Status,
headers, HTML and screenshot now come from one page load.

**The second request is gone for pages.** It had one more job: to find out before the
browser starts that an address is a file. It still does that for addresses that end like
one (`.pdf`, `.json`, `.zip`; `mayBeFile`). Production had four captures of files, and
three had such an address. The browser notices the others, a path from phases 0209 and
0212. So a page gets one request, and the capture no longer waits up to 3 seconds for an
answer before it asks for a browser.

*Not chosen:* a second request when the browser reports no headers. The result would be the
kind of record this phase removes. Such a capture has no headers artifact.

**The record says where it is from.** `headers.json` has `source: "browser"` and `url`, and
`captureSettings.headersSource` is `browser`. The first is in the WARC and tells the
comparison, the second is in the manifest and in D1, where the page and the certificate can
read it. Older captures have neither. All pages before this phase had their headers from the
Worker, so "no `headersSource`, and not a file" is a fact and not a guess.

**Older and newer headers are not compared.** The two requests got different answers without
any change on the site (user agent, cookies, compression, redirects, Cloudflare's own errors).
Every page on a schedule would have shown header changes once. `compared: false` says it
instead, in the change summary, the comparison, MCP and the dashboard. A change of the HTTP
status between these two captures doesn't show in the headers; it shows in the text and
in `render.httpStatus`.

**Cookies.** As before, `set-cookie` stays in the list and its value is `[redacted]`. The
library's quick `headers()` leaves cookie headers out, so WRL asks for `allHeaders()` and falls
back to the quick list after 2 seconds.

**The index says the page's status.** `index.cdxj` said 200 for every page, also for a 404. It
now has the status of the headers. Replay software takes any status there (read in the source
of wabac.js: only its proxy mode treats 5xx in a special way, and our bundles don't use that).

**Text files are read as bytes.** Chromium hands over a text body decoded, and the library
writes it in UTF-8. An integration test showed `ü` in ISO-8859-1 as two bytes and a missing byte
order mark. A redirect to a text file already had that fault. More files come from the browser
now, so WRL reads such a file again in the page, in raw bytes, as it did for large PDFs. A site
can forbid that (Content-Security-Policy, as on GitHub's API). Then the decoded copy is signed,
which is the same for UTF-8 without a byte order mark, and a log line says so.
