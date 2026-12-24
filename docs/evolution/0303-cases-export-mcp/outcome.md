# Outcome

`GET /v1/cases/{caseId}/export?from=&to=` sends the bundles of a case, the case
lists its parts under `export`, and the dashboard has the panel "Download
bundles". MCP has `create_case`, `list_cases`, `get_case` and `add_to_case`.

- `src/case-export.js`: the parts, the CSV, the README and the ZIP stream.
- `src/cases.js`: the route. `src/mcp.js`: the tools. `src/ui/ui-cases.js`: the
  panel.
- Tests: `test/case-export.test.js` (22), `test/case-mcp.test.js` (10) and four
  in `test/ui-cases.test.js`.

Tried with `wrangler dev` and 71 bundles of 14 MB, 994 MB in all: three files,
490 MB in 3.5 seconds, `Content-Length` equal to the file, every bundle with the
hash of what went in, accepted by `unzip -t`, Python and `ditto`. The process
levelled off at 460 MB with R2's stand-in inside, also with three downloads at
once. After a bundle was deleted, curl stopped at that point with exit code 18.

Not tried: CPU time and memory on Cloudflare, and Windows Explorer. Both are
staging checks in the hand-off.

## Backlog changes

None.
