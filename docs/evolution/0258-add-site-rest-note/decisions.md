# Decisions

- New `sites_firstRunNote(total, run, usage)` in `src/ui/ui-sites.js`,
  appended to the quote: "The daily check captures the other N pages, up to
  100 per check", plus "once next month's free captures start or after you
  add a payment method" when free captures are the limit.
- 100 is the default `maxCapturesPerCheck` of a site Add a site creates; the
  form doesn't set another cap.
- `sites_firstRun` keeps its shape, so its tests stay as they are.
- `capture-on-publish.md` says the same.
