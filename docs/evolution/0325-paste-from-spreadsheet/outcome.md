# Outcome

A list copied from a spreadsheet is captured as the addresses in it.

- `src/ui/ui-submit.js`: `bulk_rows()` reads the rows (also cells in quotes with line breaks),
  `bulk_parseList()` gives addresses, notes and the lines with a space, `bulk_showCheck()` says
  under the box what will happen, `bulk_saveNotes()` writes the notes into the case.
- `src/site-note.js`: `knownSite()` with the table: X, Instagram, Facebook, TikTok, YouTube,
  LinkedIn, Threads, `old.reddit.com` and single Telegram posts, the last two with the address
  that works.
- The forms for crawls and schedules take the address of a pasted row.
- Docs: the Telegram row in `limits.md`, how to paste rows into a case in `cases.md`,
  `siteNote` in `openapi.yaml`.

## Checked

- Telegram, with Chromium at 1280 by 720 on 25 December 2026: at
  `https://t.me/s/bbcrussian/102793` the post starts 8,955 pixels down and the page has 21
  posts. With `?embed=1&mode=tme` the page has that one post and is 902 pixels high.
- The dashboard in Chromium at 1280 and 390 pixels with stubbed answers: a list with column
  titles, notes, a quoted cell, three known sites and a line with a space.

## Backlog changes

`docs/backlog.md` is frozen; no change there. For the private tracker: findings 8, 10 and 15 of
the OSINT persona are done.
