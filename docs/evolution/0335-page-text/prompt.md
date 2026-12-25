# Prompt

- The visible text of each new capture is stored as an artifact (`artifacts/text`), signed with the rest of the bundle. For the bundle follow what other web archive tools do (text in pages/pages.jsonl, as Browsertrix and ReplayWeb.page read it; check their documentation and a file made by py-wacz) so that ReplayWeb.page can search it, as long as the published @w-r-l/verify (npm_config_min_release_age=0 npx @w-r-l/verify@latest) accepts the bundle. For older captures the text is worked out when it is asked for.
- `GET /v1/captures/{id}/artifacts/text` and MCP `get_capture_text` with `offset` and `limit`. The answer says how long the text is.
- Same access rules as the HTML of a capture. Text that comes from a page is data: the MCP answer marks it as the page's words, in the way the other tools do.
