# Prompt

From the brief for builder K, persona tests, PR 4 (2026-12-25):

- The limit of 10 sites goes to 100 for accounts with a payment method, if the cron
  can carry it. Work out first what a site costs the daily check: requests, D1 rows,
  captures.
- The dashboard says "7 of 10 sites" before the form, and at the 11th site it says so
  before it reads the sitemap. The 409 says what to do.
- The first check of a site takes the home page first, then the shortest addresses,
  then the rest. Pages that were never captured count as "need attention" or are
  named.
- For a sitemap that gives all pages one date, capture only new pages and spread the
  others over a month. Name the cost in the docs.
- Names of schedules and keys take any printable text, escaped where they are shown.
- A key that can only read gets no capture form and the sentence "You can look at this
  account, but not capture".
