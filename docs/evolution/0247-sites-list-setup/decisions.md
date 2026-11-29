# Decisions

- `listSites` batches three queries (captures by host, settings, ownership)
  and adds hosts with settings and no capture with 0 pages.
- New fields on every item: `keptCurrent` ({onPublish, dailyCheck} or null),
  `attention` (sites with settings only, else null: it costs one query per
  site, and at most 10 sites have settings), `ownership` (status or null).
- Order: sites with settings first, then pages descending, then host.
- Dashboard: "Your sites" (never folded, with a second line) and "Other
  websites you captured" (folded as before). MCP `list_sites` adds an indented
  line for sites with settings.
- Finding 6 (header counts from the sitemap, "Not in the sitemap") stays open.
