# Outcome

- **Cite** on the verification page and on the page of a capture: one text to copy, BibTeX and RIS
  to download. The docs page "Cite a web page" has the same words.
- `pages.jsonl` of a new capture names the page by its title, or by its address.
- `title` in the CSV of a page's history and of a crawl, `latest_title` in the CSV of a site's
  pages. In the API: `title` in the history and in the pages of a crawl, `last.title` in the pages
  of a site.
- The verification page shows all times in UTC.

## Checked

- The published verifier accepts a bundle with a title: 3 of 3 applicable checks.
- pandoc reads the BibTeX and the RIS file. The title in that test had `&`, `%`, quotes, braces
  and Cyrillic letters. pandoc drops the braces from the BibTeX title; BibTeX itself wasn't at hand.
- Both pages in Chromium at 390 and 1280 px: copying, both downloads, no scrolling sideways.

## Surprises

- `CSV` of the case list had its own guard against formulas and its own byte order mark. Both are
  in `ui-sites.js` now, for every list.

## Backlog changes

`docs/backlog.md` is frozen; no change there.
