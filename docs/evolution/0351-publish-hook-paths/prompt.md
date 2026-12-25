# Prompt

From the brief for builder K, persona tests, PR 2 (2026-12-25):

- The publish hook drops the whole list when one line can't be read, queues a
  sitemap check and answers 202. Take the good lines, list the bad ones under
  `rejected` with a reason, and keep 202 only if something is queued. `url`
  instead of `urls`: say what is wrong.
- The GitHub Actions guide: `git -c core.quotePath=false` so that
  "preisübersicht.md" stays readable. Run the snippet with such a file name.

The finding (persona "agency", number 6): the guide's own lines turned
`content/preisübersicht.md` into `"content/preis\303\274bersicht.md"`, with
quotes. The hook answered `{"mode":"check","status":"queued"}` with 202, the hero
page in the same call was not captured, and the workflow stayed green.
