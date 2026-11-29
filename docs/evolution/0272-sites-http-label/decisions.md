# Decisions

- The two stay two pages, as the API has them; only the labels change.
  The https page keeps the plain path, since it is the usual case.
- `sites_pageLabel` appends " (http)" to an http page's row label;
  `sites_displayUrl` drops only `https://` from the history heading and tab
  title, so an http page shows `http://...`.
- MCP `list_site_pages` appends " (http)" after the path the same way.
