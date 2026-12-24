# Outcome

Someone who has never read the API docs can capture a website: open Crawls, enter an
address, read what it costs at most, start, close the page, and get an email.

## What changed

- `src/ui/ui-crawls.js`: the form, the list and the page of a crawl. Nav entry between
  Captures and Cases.
- `src/ui/ui-schedules.js`: the estimate of the form, now for both forms.
- Links to crawls: above the list field and for a list of more than 20 addresses in
  Captures, in **Add a site** and after a sitemap that can't be read in Sites.
- `src/crawl-emails.js`, `src/email/templates/crawl-finished.js`, migration
  `0033_crawl_emails.sql`, the switch **Finished crawls**.
- `dashboardUrl` in crawls, `capturedAt`, `bundleHash` and `duplicateOf` in their pages.
- `src/ui/ui-shell.js`: no route before the signed-in view is there.
- Docs: `crawls.md`, "Preserve a website before it goes offline" rewritten around a
  crawl, links and rows on nine other pages, the landing page, `llms.txt` on both
  sites, the privacy policy.

## Commits

- Tests first: 6acf327f, 2f1af26e, bb2f5c00, 8f6b5df1, 82b4bc12.
- Code: 546ffc1f, b5f8ee89, 3151e728, a7fa2a8d, d3ff0049 (refactoring), 0676d81d,
  4524baa0.

## Surprises

- **Three faults showed only in a browser.** A page row without a link pushed its state
  to the right, a long label ran under its checkbox, and the label of the "Add a site"
  button has been too high in its box since 29 November. All string tests were green.
- **`hidden` does nothing on an element whose class sets `display`.** The rule that
  repairs it is a list of containers in `src/ui/ui-css.js`, and each new view has to be
  added to it.
- **The privacy policy left out emails that WRL has sent for months:** invoices, the
  weekly digest, site emails. The new sentence names them.

## Verified

- `test/ui-crawls.test.js` (66 tests) and `test/crawl-emails.test.js`.
- The views in Chromium at 390, 820 and 1280 px with a stubbed API: no script error,
  nothing wider than the window. The nav takes two rows at 390 px and one at the other
  widths.
- Not tested: an email in a real inbox, and the dashboard against a deployed Worker.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private tracker:

- Done: the `hashchange` listener, and the Webrecorder sentence on the landing page.
- `hidden` depends on a list of containers in `src/ui/ui-css.js`. One rule `[hidden] { display: none
  !important }` for the whole dashboard would end that; it needs a look at all views.
