# Decisions

- The data stays as it is: an error answer still starts a version when its
  text differs. Whether it should start one at all is left for later; this
  change only names it wherever the owner reads it.
- `listSiteChanges` reads `render.httpStatus` in SQL and each change carries
  `httpStatus` (null when unknown). The field is optional in the schema.
- Dashboard: Recent changes appends "HTTP 429" to the line, a version whose
  captures all answered 400 or above is labelled "error answer (HTTP X)",
  and the date answer says the capture shows an error answer of the site,
  not the page, and names the last capture of the page before it.
- The history CSV gets an `http_status` column after `bundle_hash`.
