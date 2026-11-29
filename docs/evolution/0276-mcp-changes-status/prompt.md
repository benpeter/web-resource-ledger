# Prompt

Sites PR 58 (2026-11-29): the second docs review noted that MCP
`list_site_changes` prints no HTTP status, although `GET /v1/sites/{host}/changes`
has `httpStatus` (#564) and the dashboard marks a change to an error answer. An
agent reading the tool output could not tell a site that answered 500 from an
edited page.
