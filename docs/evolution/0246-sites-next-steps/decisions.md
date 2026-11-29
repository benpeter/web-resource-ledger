# Decisions

- Capture again (failed, HTTP error, partial) and Capture now (not captured,
  page history) call `POST /v1/captures` with the URL, not
  `POST /v1/sites/{host}/check`, which creates settings (with a cap of 100) for
  a host that has none.
- Why? links: failed -> /limits/#why-captures-fail, partial and HTTP error ->
  /sites/#page-states.
- A not captured row keeps its span but in the text colour, no underline.
- The page history shows its CSV button and date question only once a capture
  has completed.
- Site page: "Set up a daily check or capture on publish" links Settings; an
  ownership note shows for confirmed ("Ownership confirmed on ...") and for
  failing or ended ("Ownership check failing."), linking Settings. Pending shows
  nothing.
- Ownership start copy: today it changes nothing; WRL will ask for it before a
  page history is published under a site name; link to /site-ownership/. The
  pending state says Cancel verification, the confirmed state keeps Remove
  verification.
- Find a page drops the scheme and the site host (with or without www.).
- The ux review asked for "Not in the sitemap" and sitemap-based counts
  (finding 6) and a Sites list with set-up sites first (finding 7): later.
