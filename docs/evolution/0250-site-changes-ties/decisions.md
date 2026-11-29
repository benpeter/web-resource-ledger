# Decisions

- Keep `before` and `nextBefore` as times (documented `date-time`, MCP takes
  an ISO time) instead of a compound cursor.
- When row `limit + 1` has the time of row `limit`, the page takes every change
  at that time (up to 200) and one more query says whether older changes
  exist; only then is `nextBefore` set.
- A page can hold more than `limit` changes; docs and the OpenAPI `limit`
  description say so.
