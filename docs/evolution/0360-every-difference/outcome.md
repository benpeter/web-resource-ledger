# Outcome

Built 2026-12-25 on `feat/every-difference`, on top of `feat/second-picture-popup`.
Tests first, then the code.

- The persona's page ("8 days" to "6 days", $49 to $59) now shows "$49 per user per
  month" and "$59 per user per month" first, then the countdown. Checked with the two
  stored captures of the persona test.
- `places` and `placeCount` are in the webhook event `capture.changed` and in
  `GET /v1/sites/{host}/changes`. The emails, Recent changes in the dashboard and MCP
  `list_site_changes` show them.
- The word comparison has a limit that works on Workers. Two different texts of 20,000
  words took 5.2 seconds here before and take 0.2 seconds now, two of 80,000 words less
  than 0.1.
- 3,060 pairs of random texts went through `compareWords`. The parts always gave both
  texts back.
- Migration 0046 has three columns. The third, `change_watches.weekly`, is for phase
  0362, so that there is one migration to apply.

## Surprises

A page with very repetitive words and more than 1,000 changed words counts as replaced
in the part between two words that occur once. The numbers of words are too high then.
The places are still right.

## Not checked

An email on staging, and a mail program other than the browser view of the HTML.

## Backlog changes

None.
