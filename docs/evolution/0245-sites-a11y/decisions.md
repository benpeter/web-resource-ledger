# Decisions

- Buttons without a variant became `btn--primary` (they fell back to the
  browser grey, 1.07:1 against the page); "Copy" became `btn--ghost`.
- Pressed filter: primary background and text colour, like a primary button.
- `.nav-links` and `.sites-filters` wrap, so 390 px no longer scrolls sideways.
- `renderSites`, `renderSite` and `renderPageHistory` focus their h1 on render,
  as Schedules, Billing and Notifications do.
- "Show N captures" stays and toggles the list with `aria-expanded`.
- Capture links lose their `aria-label`, so the name is the visible date.
- `sites_newTabHint` adds a hidden " (opens in new tab)" to every new-tab link.
- `.sites-host` and `.sites-page-link` use `--color-accent-hover` (5.5:1 on the
  page background).
- Text comparison: hidden "removed: " and "added: " in `del` and `ins`, and a
  thin space between a removed and an added word.
