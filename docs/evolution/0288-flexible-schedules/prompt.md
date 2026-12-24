# Prompt

Schedules without the old limits, with the cost shown (2026-12-24), PR 3 of the
spec for schedules, crawls and change notifications. It builds on the run engine
of phase 0287.

- Shortest interval 1 minute instead of 60. Up to 10,000 URLs in a schedule
  instead of 100. No limit to the number of schedules; an operator can still set
  one for an account with `schedules.maxSchedules`.
- DNS is looked up once per host of a list, not once per URL. The queue consumer
  still checks every URL before its capture.
- `POST /v1/schedules/estimate`: captures and cost of the next 30 days, before
  anything is saved. The cost is what the schedule adds to the price of all
  active schedules. A schedule's choice for qualified timestamps counts in it.
- The dashboard form shows the estimate, and the button names the amount. MCP
  `create_schedule` and `update_schedule` refuse until `max_cost_eur` covers the
  cost.
- Fix every text that still says hourly, 10 schedules, 10 URLs or 100 URLs: API
  reference, docs, MCP descriptions, dashboard, landing page, comparison pages.
