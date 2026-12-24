# Prompt

Crawls on a schedule, and crawls in MCP (2026-12-24, PR 8 of the schedules and crawls
spec, sections 3.11, 5.1.2, 5.2.2, 5.2.3 and 5.3).

- A schedule has either a list of pages or a crawl. With `crawl` set, `url` or `urls`
  are the start addresses. Each run is a crawl of all pages with its own signed list.
- At its end a run is compared with the run before: new, changed and gone pages. In the
  API, the webhook, the dashboard and the docs.
- The estimate counts `maxPages` per run and says "at most".
- MCP tools `start_crawl`, `get_crawl`, `list_crawls` and `cancel_crawl`, a cost check
  with `max_cost_eur`, `crawl` in `create_schedule` and `update_schedule`.
- New and gone pages in the change emails, which phase 0311 left for this one: a column
  of its own (not `notified_at`, which 0293 uses), the parts "New pages" and "Gone", the
  subject `{name}: 4 changed, 2 new, 1 gone`.
- One clear place where a comparison is stored, named in the hand-off.
- Migration 0034. Tests first.
