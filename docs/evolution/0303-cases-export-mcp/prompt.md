# Prompt

Cases, part 5 of 6 (2026-12-24): the download and the MCP tools.

- `GET /v1/cases/{caseId}/export?from=&to=` streams the original bundles of a
  case as ZIP files of up to 500 MB each, with a CSV list and a README. Nothing
  is stored.
- `GET /v1/cases/{caseId}` lists the parts with their exact sizes and links, so
  no client has to work them out.
- The announced length is exact, so a browser notices a cut file. One bundle is
  read at a time.
- A missing bundle, or one of another size, breaks the download and is logged.
  It is never skipped in silence. Reading stops when the client goes away.
- The CSV holds no notes, because spreadsheet programs run text that starts
  with `=`.
- The dashboard gets the panel "Download bundles" with one plain link per part,
  and the curl command for people who are signed in with an API key.
- MCP tools `create_case`, `list_cases`, `get_case` and `add_to_case`. No tool
  for sharing, deleting, the report or the download: making a case public and
  deleting notes are decisions of a person, and the files are binary.
- Notes can come from a page an agent has read. They are printed as data, each
  on its own indented line after "Note:".
