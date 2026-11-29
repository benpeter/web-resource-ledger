# Decisions

- Built in the browser from the pages the site page already loaded (up to
  5,000), like the page history CSV; no new API.
- One row per page in URL order; columns url, path, state, captures, versions,
  first, last capture, last change, latest capture id, status, verify url.
- Pages a check left out (not captured) are included with empty capture fields.
