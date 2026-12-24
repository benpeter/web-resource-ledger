# Prompt

Qualified (eIDAS) timestamps can be chosen per capture, per schedule and per
site (2026-12-24). Until now only the account setting (`tenants.eidas_qualified`)
decided, read at quota-check time and passed to the queue as
`qualifiedTimestamps`.

- An optional boolean `qualifiedTimestamp` on `POST /v1/captures`, on batches,
  on creating and changing schedules, and in the site settings. Omitted or null
  means the account setting. An explicit value wins in both directions, and the
  more specific one wins: capture, then schedule or site, then account.
- Price, free stamps and quota stay as they are. An explicit true that can't be
  honoured says so instead of being dropped.
- Schedules and sites return the stored value. The dashboard has a control with
  three states on the capture form, the schedule form and the site settings.
  The MCP tools take the same parameter.
- The API description, the docs and the comparison texts ("Optional
  (account-level)") say what is true afterwards.
