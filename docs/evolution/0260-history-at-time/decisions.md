# Decisions

- An optional `<input type="time">` next to the day, read as UTC like every
  date on the Sites pages, with the hint "UTC, time optional".
- `sites_atQuery(day, time)` sends `{day}T{time}:00Z`, or the day alone;
  `sites_atWhen` words the answer ("by 2026-10-05 12:30 UTC" or "by the end
  of 2026-10-05 (UTC)").
