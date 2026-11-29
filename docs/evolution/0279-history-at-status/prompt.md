# Prompt

Sites PR 61 (2026-11-29): final read-only pass on staging, P2-2. For
Wikipedia's `/wiki/Web_archiving` with `at: 2026-11-28`, MCP
`get_page_history` returned the HTTP 429 capture with no status, while the
dashboard says "It shows an error answer of the site (HTTP 429), not the
page." The REST `at.before` and `at.after` carried no `httpStatus` either.
