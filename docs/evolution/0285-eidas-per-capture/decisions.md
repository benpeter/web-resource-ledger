# Decisions

- **The queue message stays as it is.** Each producer works out the choice and
  sends the same `qualifiedTimestamps` boolean, so capture, WACZ, metering and
  billing are untouched. A stamp counts when it was obtained
  (`qualifiedTimestampStatus` `present`), whichever setting asked for it.
- **Stamps past the free 50 without a payment method: as before.** The code has
  no check there. The stamp is made and counted, and the meter reports only
  accounts with a payment method. An explicit `true` goes the same way. The
  "402 with billing portal link" in `positioning.md` is not in the code for
  this setting.
- **`true` answers 503 without a `QUALIFIED_TSA_URL`** ("Qualified timestamps
  are not configured"), as the certificate, verification and signing routes do
  for a missing configuration. MCP tools give the same text as a tool error. Only a
  self-hosted instance can see it. A TSA that fails during the capture is
  handled as before: the capture completes and its record says
  `"qualified": false`.
- **The batch takes one choice for all URLs.** Batch items have only `url`.
- **Migration 0030 adds three nullable columns:** `schedules.qualified_timestamp`,
  `sites.qualified_timestamp` and `sites.check_request_qualified`. NULL follows
  the account. Code without them keeps working (every INSERT names its
  columns); the new code needs them, so the migration goes in before the deploy.
- **`POST /v1/sites/{host}/check` and `check_site` take the choice too**, for
  that call only. For a sitemap check it waits in `check_request_qualified`
  until the check has run, like `check_request_max`.
- **The publish hook ignores the field**, like `maxCaptures`: a leaked hook URL
  can't turn on paid timestamps. The site's setting applies to its captures.
- **A plain `POST /v1/captures` doesn't look up the site.** The site's choice is
  for its checks and hook. The dashboard's Capture buttons in a site's page list
  and in a page's history send the site's choice themselves. The history reads
  the site's settings for it, so it never sends the choice of another site
  opened before.
- **The capture scope is enough.** The account setting takes a session; a
  capture's, schedule's or site's choice also takes an API key with the
  `capture` scope, since those routes do.
- **The state in "Use the account setting (on)" needs a session.** The settings
  route answers an API key with 401, which signs the dashboard out, so with a
  key the option has no state.
- **The dashboard sends the field only when a choice was made** (capture, list,
  new schedule) or changed (schedule edit). The site settings always send it,
  like their other fields.
- **The Billing page is unchanged.** It shows its Qualified Timestamps section
  only when the account setting is on, and without numbers, since
  `GET /v1/account/usage` returns none. An account that uses them only on a schedule or
  a site sees them on its Stripe invoice, not on that page. Returning the count
  from `GET /v1/account/usage` would close this for both cases.
