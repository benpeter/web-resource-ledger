# Prompt

From the coordinator's brief "what the server really answered" (2026-12-25), after a persona test in which a court expert read WRL's files (findings 3 and 10).

This changes src/capture.js. Builder E changes it at the same time (picture height, blank pictures, a second picture after a pop-up), so touch as little as possible around the screenshots and keep your additions in functions of their own (a new file in src/). In `defaultRenderer()` use its `logLine`; never read page state after an awaited log call.
## PR 1, branch fix/headers-of-the-page (0342)

WRL gets the response headers with a second request from the Worker (`captureHeaders`), not from the browser. For three captures of German federal court sites (cap_661de9123bd741b186901599fd92a21a, cap_7511930647b048758f0be81730379437, cap_db7a0dd2e5984d55bd6c50d13f7dbdf3 on staging) Cloudflare answered that request itself with 525 and "server: cloudflare", and WRL signed it as the site's answer, while the browser had got 200 or 404.

- Use the headers of the browser's own page load (the main frame's final response) as the record. Think about what the second request is still for (for example a file that is not a web page, or when the browser gives no headers) and drop it where nothing needs it. One request less is also kinder to the captured site.
- Header names and values as the browser reports them can differ from the wire (merged duplicates, HTTP/2 lower case, set-cookie). Say in the docs what is recorded. Which headers are left out today (cookies?) stays left out.
- The WARC record, the headers artifact, the comparison of headers and the docs have to agree. Old captures keep theirs; the page and the certificate say for old ones "separate request" if that can be told from the record without a guess.
- Comparisons between an old and a new capture would show header changes that come from the method. Look at how the header comparison and `diff_captures` count changes and avoid a false "changed".
- A page behind a redirect: status and headers of the final page, the chain is PR 2.

