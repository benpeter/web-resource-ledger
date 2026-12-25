# Prompt

From the brief for builder M, persona tests, PR 2 (2026-12-25): notices and hidden
text are no change.

- Text of the consent and privacy boxes of well-known tools (OneTrust, Cookiebot,
  Usercentrics, Didomi, Sourcepoint, TrustArc, Osano and the like, by the id or class
  of their container) isn't compared. Take the containers from the captures in the
  finding and from the rules of the autoconsent package, don't make up names. The
  capture stays complete.
- Text that isn't displayed: the docs say "WRL compares the text a visitor can read",
  and `display:none` counts. Find out what can be done cheaply when the capture is
  made. If the comparison changes its basis, the first run after the deploy must not
  report every page as changed.
- A stored text hash from before must not be compared with a new one of another
  version.

The findings (persona "price watcher"): 5 of 14 competitor pages were reported as
changed within half an hour, all wrongly. The privacy notices depend on the city from
which WRL opened the page. A page of the persona's own had a hidden line that changed,
and WRL reported that as well.
