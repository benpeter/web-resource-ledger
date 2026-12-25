# Decisions

**The question of the brief has no answer in the record.** "Was this really that site's server?"
needs the server's IP address and its certificate. The first version stored both, and with a local
Chromium seven of seven sites gave them. On staging none of eight did. Cloudflare's browser reports
neither, and it gives no error. It also says HTTP/1.1 for github.com, which speaks HTTP/2, so
it talks to a proxy, and the protocol is a fact about the proxy.

So the IP address, the certificate, the protocol and all their code are out again. A field that is
always empty would promise something in the docs that nobody gets. The docs say in one sentence that a
record doesn't show which server answered.

*Not chosen:* a request of the Worker for the certificate, or a DNS lookup. Both are a second
connection. It can reach another server than the browser did, which is the fault phase 0342 removed.

**What stays: the redirects and the browser's version**, in `captureSettings.pageLoad.steps` and
`captureSettings.browserVersion`. They are signed in `datapackage.json` like `browserLocation`.
The verifier checks hashes, not fields, so older and newer bundles both pass. No migration.

**A step the browser made itself has the status `null`.** Chromium goes from http to https by itself
for a host that wants https only (HSTS), and reports that as an answer with status 307. No server
sent it. The first version signed "HTTP 307 from http://github.com/", which is false. Chromium
marks such an answer with the header `Non-Authoritative-Reason`. `null` is the smallest form: the
status of an answer that didn't exist. The sentence is "The browser itself went from
http://github.com/ to https".

A server could send that header too. WRL believes it only for an http address. Then the record
lacks the status of a redirect that this server hid on purpose, and still has the address.

**Sentences, not a table of fields**, on the verification page, in the dashboard and in MCP. One
function writes the rows for MCP and one for the browser; a test compares them.
