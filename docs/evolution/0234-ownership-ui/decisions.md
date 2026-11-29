# Decisions

- The Settings page of a site gets an Ownership section after "Capture on
  publish". Texts come from the public-history spec's copy, in the form for the
  time before the public history ships: nothing points at a feature that isn't
  there yet.
- Pending or ended: the token with a copy button, then two tabs (file, DNS)
  with their own check buttons. The file tab offers the file as a download.
  The tab list follows the ARIA tabs pattern (arrow keys move between tabs).
- Confirmed or failing: when WRL checked last and checks next, Check now,
  Show the token, Remove verification. A failing check shows a warning, an
  ended one an alert.
- After a check, each result is shown in plain words per reason, with the
  file address or DNS name filled in, instead of the reason code.
- `publicOwnership` now returns `unreachableSince`, so the page can say since
  when WRL could not reach the site. The field was stored but not returned.
- The heading of the Settings page names the site ("Settings for example.com").
