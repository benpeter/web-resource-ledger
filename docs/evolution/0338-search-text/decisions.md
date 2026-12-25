# Decisions

- **FTS5 in D1.** Cloudflare's docs list it, and it works in the local D1. D1 doesn't give its
  version, so one `SELECT` asked staging and production for a function of SQLite 3.45. Both have
  it. `contentless_delete` needs 3.43.
- **The index holds no copy of the text** (`content=''`). The text is in R2 since phase 0335, so
  the words around a match are read from there. An index with the text takes 1.5 times the size of
  the text, one without it 0.45 times.
- **One entry per different text of an account.** Most scheduled captures have the text of the one
  before. `captures.text_hash` leads from an entry to its captures.
- **The tenant is a word of the index**, and the query also checks `tenant_id` in both tables. So
  a search reads only the entries of the account, and an error in one check leaves the other.
- **Triggers empty the index.** Captures are deleted in three places (retention, a security check,
  a deleted account), and the next place will be covered too.
- **100,000 characters per capture.** The mean text of a sample of 1,000 pages had 44,000. D1
  takes 2 MB per value and bills written rows. Only very long pages lose their end.
- **A new parameter `q`.** `url_contains` stays as it is: 0317 has it in bookmarks and MCP. `q`
  finds the address too, so the dashboard has one box. An old address with `find=` works, and
  finds more.
- **All words, and the last one as a beginning.** The box searches while you type, so a word is
  often unfinished. From three characters on, because one letter would find nearly every page.
- **No operators.** Each word goes to FTS5 as a string. `OR` and `text:` are words to look for.
- **A withheld capture isn't found**, in no list. In a case its note still finds it: the note is
  the user's own text, and the case lists the capture anyway.
- **Files are not searched.** WRL has no text of a PDF. Its address finds it.
- **Older captures are backfilled**, 20 a minute in the cron that exists. Production has 382
  complete captures, so 20 minutes; staging 2,187, about two hours. The backfill also stores
  `text.txt`, so the words around a match don't need the HTML each time. The signed bundles of
  these captures stay as they are. At the end it reads one KV key a minute.
- **The dashboard hides rows of a case** and doesn't build them again, so an open note stays open.
- **The privacy policy names the index**, because it is a new place where page text is kept. Its
  date is unchanged; whoever deploys this sets it.

## What 100,000 captures cost

The sample: 1,000 pages of 20 sites, cut at 100,000 characters, 32.7 KB each on average.

| | Size |
|---|---|
| Index, 0.45 of the text | 1.4 GB |
| `search_texts` and the index on `captures` | about 0.03 GB |

That is about 1.1 US dollars a month at 0.75 per GB, and nothing while the account is below the
5 GB that are included. It is the upper end: every text here is different. D1 ends at 10 GB, so
the index alone would reach that at about 700,000 different texts. At the time of this phase
production has 356.

Time, in SQLite 3.53 on a Mac with 100,000 made-up texts of 1,200 words and an account that has
50,000 of them: 0.05 to 0.17 s for the count and up to 0.12 s for the rows. An account with 2,000
captures: at most 0.06 s each. After that, the words around the matches are read from R2, five
files at a time.
