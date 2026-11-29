# Decisions

- `#/sites` lists sites; sites with fewer than 3 pages fold into one button
  ("50 other sites with 1 or 2 pages"), so an account that captures single
  pages from many sites doesn't get a list of hundreds.
- `#/sites/{host}` loads the totals and up to 5,000 pages in two requests and
  builds the tree in the browser (`sites_buildTree`), so opening a folder costs
  no request. Folders are filled when first opened; a folder shows 200 entries
  and a "Show more" button.
- `/a`, `/a/` and `/a?x=1` are three page rows of one node; a node with one
  page and no children shows as that page.
- Filters (needs attention, changed) and the search show a flat list instead of
  the tree.
- Accessibility: nested lists with a button per folder (`aria-expanded`,
  `aria-controls`), no `role="tree"`; state as text in a badge; counts through
  a live region; `<time>` with the full timestamp in `title`.
- The nav shows Sites for API-key sign-ins too: the endpoints need `read` only.
- Page rows link to the latest capture until a page history view exists.
