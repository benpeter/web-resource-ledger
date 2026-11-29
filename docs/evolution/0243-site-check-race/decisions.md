# Decisions

- `requestSiteCheck` stores the time of the newest request. The 5-minute
  pace stays in `listSitesDueForCheck` (it compares `last_check_at`, not the
  request time), so a stream of calls still gets one check per 5 minutes.
- `recordSiteCheck` takes the one-off cap the check ran with and clears
  `check_request_max` unless a request later than the check start brought a
  different number. A request during the check with the same number is
  treated as served.
- Fixed the header comments of `src/site-check.js`, which still said finding
  edited pages by `<lastmod>` comes later.
