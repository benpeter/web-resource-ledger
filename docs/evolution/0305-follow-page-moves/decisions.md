# Decisions

- **Follow, with a check, instead of block.** The rule against moves to other
  hosts was written to keep a page from sending the browser to a private address.
  It never saw a server's redirect: Playwright shows a route handler only the
  first address of a redirect chain. So the harmless case failed (a sign-in host
  that sends the visitor back) and the case it was written for went through.
- **The check is the one of a URL to capture**: `validateUrl()` for the host (no
  private address, the name exists) and Google Web Risk for the address. The
  limits on length and double encoding are left out. They exist to keep crafted
  URLs out of our own records and requests, and sign-in addresses break both.
- **Two places, one function.** The page's own moves are checked in the route
  handler, before they load. A redirect is checked by where the page ended,
  because Playwright doesn't show the steps in between. The browser runs at
  Cloudflare, so a private address there is not in our network; the check keeps
  such a page out of a signed record.
- **A refused move is cancelled with `aborted`, not `blockedbyclient`.** Chromium
  shows its own error page for the second and stays on the page for the first.
  The capture then shows the page that was asked for. When the refusal comes
  before the load event, that event never fires, and the capture ends as partial
  after 20 seconds.
- **An error page at the end fails the capture**, whenever it appeared. Its
  address is `chrome-error://chromewebdata/`, so this needs no further call to
  the page.
- **The screenshot follows the page.** The first screenshot is taken before the
  consent step. When another document has loaded since then, WRL takes the
  screenshot again, as it does after a consent click. The earlier one is not
  stored: `screenshotBefore` means "before the cookie banner was answered".
- **At most ten checked addresses per capture**, so that a page which sends the
  browser back and forth ends.
- **The consent step ignores links to other hosts.** "User Agreement" matched the
  word "agree", and WRL clicked it on reddit.com. The label rule now excludes
  "agreement", "acceptable" and "acceptance", and a link that leads to another
  host is never an answer to a banner, whatever it says.
- **Not done:** the nightly Web Risk check of finished captures asks about the
  requested URL only, not about the final address. That is so for redirects
  today, and it needs its own query and quarantine by final address.
