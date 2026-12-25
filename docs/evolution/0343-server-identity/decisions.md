# Decisions

**One field, `captureSettings.pageLoad`.** It is signed in `datapackage.json` like
`browserLocation`, and the API returns it already. The verifier checks hashes, not fields, so
older and newer bundles both pass. No migration.

**What the browser gives without another request:**

| Fact | Where it comes from |
|---|---|
| Redirects, status of each step | the main frame's responses |
| IP address and port, protocol | `serverAddr()`, `httpVersion()` |
| TLS version, issuer, subject, dates | `securityDetails()` |
| Names, organizations, fingerprint | the certificate, from the DevTools command `Network.getCertificate` |
| Browser version | `browser.version()` |

DNS answers would need a lookup of our own, which could get another answer than the browser did.
They are left out, and the docs say so.

**WRL listens for the certificate only until the page answers.** Chromium hands out a certificate
only to a session that was listening when the answer came. Such a session also gets each network
message of the page a second time. Listening for the whole load of a page with 1200 requests took
24 to 31 seconds instead of 14 to 15 (local Chrome 126, three loads each). So WRL asks for the
certificate at the page's first answer and stops listening.

*Tried and dropped:* listening again when the page goes to another address. The certificate never
came, in 8 of 8 tries. When WRL holds the navigation until the browser has confirmed the
command, both wait for each other and the page doesn't load. So after a page went to another host by
itself, the record has what `securityDetails()` says, without names and fingerprint. A reload on the
same address uses the certificate of the first answer when both dates are the same to the second.

**A private IP address is not stored.** WRL opens public addresses only, so a private one would be
a proxy between the browser and the site. That would be a false statement about the site.

**Sentences, not a table of fields.** A judge or a client reads the public page. It says who issued
the certificate, to whom, and that a CDN can answer for a site. Over http it says that the server
did not prove who it is. One function writes the rows for MCP and one for the browser; a test
compares them.

**At most 20 names.** A CDN's certificate can have a hundred. The names for the page's host come
first and `namesTotal` has the count.

## Not in this phase

- The certification PDF. Phase `fix/certificate` rewrites that file at the same time.
- Rows in the `@w-r-l/verify` report. Version 0.10.0 is being built at the same time. `pageLoadRows`
  has the texts.
- The certificate itself (as a file) and the rest of its chain.
