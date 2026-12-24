# Prompt

Crawls in the dashboard, email, docs (2026-12-24, PR 6 of the schedules and crawls
spec, sections 4.7 D and E, 5.2, 5.4 to 5.6).

- `#/crawls` with a form and the list, `#/crawls/{id}` with the progress and the pages
  of a crawl. A nav entry. Links from Captures and Sites. The cost is on the screen
  before anything starts.
- An email when a crawl that took longer than 5 minutes is done or stopped, and one
  when it has to wait for captures. One switch on the Notifications page. Migration
  0033.
- The docs page `crawls.md`, the texts marked "6" on the landing page and the
  comparison pages, the privacy text.
- `dashboardUrl` in the API.
- From the coordinator: the `hashchange` listener in `src/ui/ui-shell.js` calls
  `route()` while the sign-in check, the terms or the welcome page is on screen, and a
  view then throws. Failing test first. Look at the nav at 390, 820 and 1280 px with
  "Crawls" in it.
- Tests first: each cost line, each status text, each reason text, the button for the
  other pages, the emails with their conditions.
