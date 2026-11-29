# Decisions

- The column is `latest_http_status`, next to `latest_status`, as the other
  columns of the latest capture carry the `latest_` prefix. The history and
  changes CSVs call theirs `http_status` because each row is one capture.
- It is empty when the latest capture has no HTTP status (failed or not
  captured).
- A column for "not in the sitemap" is left out: the server keeps only 100
  such URLs per check, so the column would be wrong for larger sites.
