# Decisions

- `failing` keeps "Ownership check failing."; `ended` says "Ownership
  verification ended.", as Settings does.
- Times: `hourCycle: 'h23'` in the Sites, capture page and Compare
  formatters. A record of times compares more easily on a 24-hour clock.
- A version with exactly one capture shows its row; versions with more keep
  the Show/Hide button. The first version still shows all captures.
- Back links use `--color-accent-hover`, the colour #540 gave host and page
  links (5.5:1). `.sites-empty a` joins the themed links, and all themed
  text links get the 2 px focus ring.
- Add a site with nothing captured yet: "The sitemap lists 312 pages. All
  312 are free this month." The cost line already starts with the count.
- Left for later: the wait setting's section, query-variant folders, a
  "Capture these N" button at 390 px, "Show older changes" focus, a count
  on the Changed filter, the Add a site toggle marker.
