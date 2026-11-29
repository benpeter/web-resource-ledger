# Decisions

- With a last check that read the sitemap, the header says "{pagesRead} pages
  in the sitemap · {pages} captured · {attention} need attention"; without one
  it keeps pages and captures.
- "left for the next check" only when the site has a hook or the daily check;
  else "not captured".
- Not captured filter: "(100+)" when `leftOutCount` is larger than the stored
  `leftOut` list.
- "Not in the sitemap" for pages on record outside the last sitemap read needs
  the sitemap URL list, which a check does not store: left out.
