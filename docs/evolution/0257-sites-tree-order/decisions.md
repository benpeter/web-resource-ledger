# Decisions

- `sites_onlyPage(node)` in `src/ui/ui-sites.js` returns the one page under
  a folder, however deep, from the subtree sums; `sites_fillNode` shows such
  a folder as that page's row with its full path.
- `sites_nameCompare` uses `localeCompare` with `numeric: true` for folder
  names and for the pages of a folder (query variants).
- Filtered lists, the CSV and the API keep URL order.
