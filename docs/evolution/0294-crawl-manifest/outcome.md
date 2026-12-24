# Outcome

A crawl ends with one link that says what was captured, how the pages were chosen and
what is missing. Whoever gets the link can check the list and all captures in it
without an account.

## What changed

- `src/crawl-manifest.js`: makes, signs and checks the list. The last step of each tick.
- `src/crawl-public.js`: `GET /v1/crawls/{crawlId}/manifest` and
  `GET /v1/verify/{crawlId}`, as JSON and as a page without a script.
- `crawl.complete` for webhooks. The email about a crawl waits for the list and links it.
- `manifestUrl` and `verifyUrl` in crawls, **Signed list** in the dashboard.
- `migrations/0037_crawl_list.sql`: `list_tries` and the index `idx_crawls_list`.
- `src/crawl-reasons.js`: the words for why a page is missing, now shared by the
  dashboard and the page. `publicKeyFor()` in `src/verify.js` and `siteOf()` in
  `src/host.js` are shared too.
- Deleting an account deletes its lists in R2.
- Docs: "The signed list" in `crawls.md`, the event in `webhooks.md`, a paragraph each in
  `verification.md`, `notifications.md` and "Preserve a website", the landing page.

## Commits

- Tests first: 4c26d586, 9eab9ad9, 17e358e8.
- Code: cc69c219.

## Surprises

- **A quarantined capture still has the status `complete`** in D1, next to a column of
  its own. The first version counted it as available; the test found it.
- **The verifier needs no change.** `@w-r-l/verify` 0.6.0 and 0.8.0 accept the ZIP, because
  it is packed like a capture. They call it "this capture" in the verdict.
- **Addresses alone can fill the memory.** 10,000 left out pages with addresses of 2,000
  characters are 40 MB before anything is signed. The list has a budget for them now.

## Verified

- `test/crawl-manifest.test.js` (36 tests). The one with 10,000 captures and 10,000 other
  pages takes 0.3 seconds on a laptop, with making and checking the list.
- `test/integration/crawl.test.js`: a crawl with a real browser ends with a list whose
  check compares all captures.
- `@w-r-l/verify` 0.6.0 (npm) and 0.8.0 (this repo) on a list signed with a timestamp of
  DigiCert: 5 of 5 checks, exit code 0. With one changed number in `crawl.json`: exit
  code 1, "File integrity" fails.
- The page in Chromium at 390 and 1280 px: nothing wider than the window.
- Not tested: a list on a deployed Worker, and the CPU time of a long list there.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private tracker:

- `@w-r-l/verify` could know `wrlRecord.kind: "crawl"`: say "list" instead of "capture",
  show the counts, and check the bundles of the captures from a folder (`--captures`), as
  it does for case reports.
- `npx @w-r-l/verify <verifyUrl of a crawl>` answers with an error, because the CLI knows
  only the addresses of captures.
