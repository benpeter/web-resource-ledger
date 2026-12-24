# Outcome

A Chrome extension in `packages/extension`, plain JavaScript without a bundler.
The server is unchanged.

- **Capture**: the current page (button, right-click, Alt+Shift+W), a link, or
  the tabs of a window after a list with the number of pages.
- **Sign in** on the WRL page; the extension creates its own key. A pasted key
  works too.
- **Results** in the popup and on the tabs page: verification link, dashboard,
  the reason and "Try again".
- **Docs** page with the ZIP, which the docs build makes, and
  [`docs/chrome-extension/store-listing.md`](../../chrome-extension/store-listing.md)
  with everything for the Chrome Web Store.

## Tested

- 55 unit tests, on Node 22 and 24. They run in the `test-docs` CI job.
- 14 end-to-end tests: the extension in Chromium against a stub API, with the
  real popup, and with the service worker stopped in the middle of a batch.
- Sign-in, terms, key, usage and disconnect against the real Worker in
  `wrangler dev`, with a session made for the test. This found the three points
  under "Sign-in" in [decisions.md](decisions.md).
- Staging, 13 captures: a wrong and a right key, one page, 11 tabs with one site
  that doesn't exist, and one qualified timestamp. The rate limit was shared with
  another session at that moment, so the first group was refused with a 429 and
  went out in the next minute.
- axe-core on every page and popup state, light and dark: no WCAG 2.2 AA or
  best-practice findings.

## Not tested

- Clicking "Allow" in Chrome's permission prompt, the real right-click menu and
  the real key press. A headless browser can't do them. The tests send the
  events that Chrome would send, and the prompt was seen to open without an
  error.
- Signing in with a real GitHub account or an emailed link.
- Incognito windows. Chrome's documentation says that an extension like this one
  can't open its own pages there, so the popup leaves out the tabs button.
- A screen reader. The roles, names and live regions were checked by tests and
  axe only.

## Surprises

- The API accepts the session cookie from an extension with host permission, so
  the sign-in without a pasted key needed no server change.
- The settings text said that nobody else gets the addresses. The privacy policy
  showed that WRL sends them to Google Web Risk before a capture. The text now
  says what the extension sends, and links the policy.

## Backlog changes

None in `docs/backlog.md`, which is frozen. For the private tracker:

- Submit the extension to the Chrome Web Store. The steps for a person are in
  the store listing.
- Add the paragraph about the extension to the privacy policy.
- After the listing is live, replace the ZIP part of the docs page.
- Later, if people ask: Firefox and Edge, translations.
