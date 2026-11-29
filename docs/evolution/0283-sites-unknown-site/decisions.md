# Decisions

- `sites_showUnknownSite` hides Settings, the CSV button and the filter and
  search row, and shows the same **Set up this site** link and hint as a
  site without settings (`sites_checkControls(null, host)`).
- `.sites-controls` sets `display: flex`, so it joins the CSS rule that
  makes `[hidden]` win.
- Recent changes stays hidden, as before: it only shows when there are
  changes.
