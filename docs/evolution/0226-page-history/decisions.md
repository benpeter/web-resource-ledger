# Decisions

- The route is `GET /v1/sites/{host}/history?url=`, not the plan's
  `/v1/captures/history`: GET routes under `/v1/captures/` are public with
  optional auth, and a private route among them invites mistakes. The host in
  the path also keeps it with the other site routes.
- A version starts at the first complete capture and at each complete
  capture with `text_changed = 1`. This matches `versions` in the pages list
  and needs no text hash for captures made before change detection (0221);
  their `textHash` is null.
- Failed and pending captures are `attempts` and belong to no version.
- `source` is the stored `captures.source` (publish, check), else `schedule`
  when the capture has a schedule, else `request`.
- `at` with a date means the end of that day in UTC, so "on 5 October"
  includes captures made that day.
- The latest 5,000 captures of a page are read, with `truncated` when there
  are more.
- The dashboard's page rows link to the page history instead of the latest
  capture, which the history lists first.
