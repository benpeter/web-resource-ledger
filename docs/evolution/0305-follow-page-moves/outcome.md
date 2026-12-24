# Outcome

A page whose own script or meta refresh goes on to another host is followed and
captured, once the address passes the checks of a URL to capture. A server's
redirect gets the same check when the page is there.

- `src/capture.js`: `checkMoveTarget()` (host check and Web Risk), used in the
  route handler, for the page's address at the end, and for a file the browser was
  redirected to. A refused move leaves the page as it is.
- A capture that ends at Chromium's error page fails, at whatever moment the page
  went there.
- The screenshot is taken again when another document has loaded since.
- `src/consent-wall.js`: "User Agreement", "Acceptable Use Policy" and links to
  other hosts are no answers to a cookie banner.
- Docs: `verification.md`, `limits.md`, `openapi.yaml`, the Coralogix event list.

Tests: `test/move-target.test.js`, new cases in `test/consent-wall.test.js`, and
eleven integration tests in real Chromium. They let a page move after 0, 1 and 2
seconds to a host that answers, to a refused address and to a port where nothing
answers. A run with eight more moments between 0.6 and 4 seconds gave the same
results; after three seconds the capture is done before the page moves.

## Surprises

- **Reddit was a different bug.** The log showed `cross_domain_blocked` for
  redditinc.com, which looked like a page that moves by itself. WRL's own consent
  step had clicked "User Agreement". The capture was fine otherwise, because that
  step goes back to the page, but its signed record said that WRL accepted cookies.
- **The abort reason decides what Chromium shows.** `blockedbyclient` replaces the
  page with an error page, `aborted` keeps it. The rest of the route handler still
  uses the first, which is right for images and scripts.
- **`location.href = ...` during loading suppresses the load event** for good when
  the move is then cancelled. Such a capture is partial. It only happens for
  addresses WRL refuses.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private tracker:

- Item 111 (redirects to other hosts) is answered: followed and checked.
- New: the nightly Web Risk check of finished captures should ask about the final
  address too.
