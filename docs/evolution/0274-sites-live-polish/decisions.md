# Decisions

- `last.verifyUrl` is null unless the latest capture is complete; the
  schema field becomes nullable. The CSV already wrote an empty cell for
  null, and MCP leaves the link out.
- `sameText` is null when `before` or `after` is missing, as the schema
  describes "nothing WRL compared". Dashboard and MCP check for a missing
  side before reading it, so their wording is unchanged.
- MCP `check_site` passes any given list to the hook logic, so an empty
  list starts nothing; leaving `urls` out still asks for a check.
- The dashboard maps the three API field names in Settings errors to the
  page's labels rather than changing the API's messages.
- Left: P3-11 (Settings of a new site gains its check button only after a
  reload), 16 (MCP wording), 18 (ownership tab messages), 21 (an empty 404
  body recorded as a failed capture), 23 (list count with pages outside the
  sitemap).
