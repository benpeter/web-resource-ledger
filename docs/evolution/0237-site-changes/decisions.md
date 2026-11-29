# Decisions

- `GET /v1/sites/{host}/changes`: one row per complete capture with
  `text_changed = 1` that is not the page's first complete capture, newest
  first. `version` and the comparison base are computed with window functions
  per URL, so they match the page history (first complete capture is version
  1, each change adds one; the base is the complete capture before).
- `since` (a date means the start of the day, unlike `at` in the history,
  which means its end), `limit` 1 to 200 (50), and `before` with `nextBefore`
  as a time cursor. Ties at the same millisecond are not expected for one site.
- A site without captures answers 200 with an empty list, not 404: "nothing
  changed" is a valid answer and the dashboard hides the list then.
- MCP `list_site_changes` (tool 18), read scope, one line per change with the
  comparison link.
- Dashboard: a Recent changes list on the site page with the last 10, loaded
  apart from the tree so a slow query doesn't hold the tree up, and Show older
  changes for the next 10.
