# Decisions

- The how-tos are top-level docs pages like the other guides:
  `/github-actions/` and `/wordpress/`, listed under Capture on Publish in
  the nav with short titles.
- The article "What Did Your Pricing Page Say in March?" goes on the docs
  site as `/pricing-page-history/`, next to the Supreme Court study, since
  WRL has no blog.
- Landing: a fifth use-case card ("Your Own Website") with a rule that lays
  the five cards out as three and two from 1024 px; one FAQ entry with its
  JSON-LD twin; the "When to Use Something Else" intro and Webrecorder card
  no longer say WRL only captures on demand or can't record whole sites.
- The FAQ answer says which trigger does what (the hook captures changed
  pages, the daily check new ones) until checks compare `lastmod`.
- Claims left out: legal references the use-case notes had from memory,
  competitor prices and gaps from the market research, any statement that a
  court or regulator accepts a capture, WORM and 17a-4(f).
- `sites.md`: "What a page said on a date" points to the page history
  (0226); a `not_captured` row (dashboard only) in the states table.
