# Decisions

- Checks run later from the minute cron, so the dashboard can't set the cap
  back right after asking for the check. The request carries its own cap
  instead: `POST /v1/sites/{host}/check {"maxCaptures": n}` stores
  `check_request_max` (migration 0028), the check uses it over
  `maxCapturesPerCheck`, and recording the check clears it.
- 1 to 1,000, the same range as `maxCapturesPerCheck`, and the dashboard's
  first run was already limited to 1,000.
- Only an API key or a dashboard session can set it. The publish hook ignores
  it, so a leaked hook URL can't raise what a check costs. MCP `check_site`
  doesn't offer it.
- A later request without `maxCaptures` keeps an earlier one until a check has
  run; whichever check runs next (requested or daily) uses it.
- Sites set up before this keep the cap their first run saved. Changing them
  back would guess at what the owner wants; the Settings page shows the cap.
