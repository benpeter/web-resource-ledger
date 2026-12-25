# Prompt

Find a capture again (2026-12-25). An agent played Nadia, a research assistant who comes
back after three weeks to an account with 686 captures. She had no search and no filter,
and "Load more" stopped working at the eleventh click. Findings 2, 3, 11 and 14 of her
report.

- The Captures page gets a search box for a part of the address, the buttons All,
  Captured, Failed and Changed, and two dates. It looks and works like the bar on the page
  of a crawl. If the filters of `GET /v1/captures` can't find a part of an address, extend
  the API in the smallest way that stays fast with 100,000 captures of one account.
- The filter is in the page's address, so Back, reload and a bookmark work. Opening a
  capture and pressing Back brings the same rows and the same place.
- "Load more" brings more rows at once. The button comes back after an error, and the
  message is where the person is looking. When the API answers 429 with a short time, the
  page waits, says so and goes on by itself.
- One link to the list by website. The Sites page starts with what it is for everybody,
  and gets a box to find a website once there are more than about 10.
- The times in the list stay as they are. Another phase does those.
