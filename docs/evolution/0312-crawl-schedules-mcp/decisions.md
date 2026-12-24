# Decisions

**The run before is the last one with the same settings that captured something.** The
spec says the last finished run. A run that found no captures left has no pages, and
after a change of the start address or the page limit every page would be new or gone.

**A page is new if the run before didn't find it. If that run did not see the whole
site, no earlier capture of the schedule may show it either.** With 200 free captures a
month many runs end early, and the next complete run would call the rest of the site new.

**A page that answers 404 the first time it is captured is not new.** It is a broken link.

**"No link leads to it any more" needs proof.** Both runs have to end with
`all_pages_done`, as in the spec. That is not enough: when the page with the links
fails, answers with an error or loads only in part, everything below it would be gone.
So the page that led to it before has to be readable now, or be gone itself. The same
goes for robots.txt, the sitemap, and pages that were counted but not listed.

**Gone pages without a link are rows of the new run.** They have the state `left_out`,
the reason `not_linked` and no capture. The page list shows them only with
`change=gone`. They are not in the counts or in the signed list, because the run didn't
find them.

**The comparison runs one tick after the end.** Whether the text of the last capture
changed is stored a few seconds after the capture. The signed list, the webhook and the
emails wait for it, so `crawl.complete` has the numbers.

**A crawl that runs keeps the next one from starting until it ends.** A list lets the
next run start once all its pages have started. A crawl can still find pages then.

**Pausing or deleting a schedule cancels its crawl also when no page waits.** The links
of a page that is being captured would start new ones.

**A site that refuses five times in a row ends the crawl of a schedule too.** Phase 0292
left out all runs of schedules, because the user watches the pages of a list. Nobody
named the pages of a crawl.

**`robots: ignore` is not an input of the MCP tools.** An agent has to follow robots.txt.
The owner of a site can set it in the dashboard or the API.

**The schedule form has the fields of the crawl form.** Both forms use the same
functions (`crawls_choice`, `crawls_linkFields`), so a new option of a crawl appears in
both.

**The cost line of a crawl says the number of runs, not "once a week".** 30 days have
four or five Mondays, and the cost is that number times the page limit.

**"Put on a schedule" fills in the form and saves nothing.** The cost of a schedule is
another one than that of the crawl, so the user sees it before pressing the button.

**The page of a run always says what it was compared with.** Without an earlier run with
the same settings it says so. Otherwise a run after a change of the page limit looks as
if the comparison were broken.

**No badge "Unchanged" for a schedule that crawls.** The badge shows the last capture of
a schedule. For a crawl that is one page of many, and the second line of the row has the
numbers of the whole run.

**A CSV file is captured like a PDF.** The staging crawl showed that a linked `.csv` is
queued like a page. The capture path fetches a file that the browser would download, and
the crawl ends with a capture of the file (integration test in phase 0294). So no file
type was added to those that are left out.
