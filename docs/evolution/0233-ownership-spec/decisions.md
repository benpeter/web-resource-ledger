# Decisions

- Ownership moves to its own table `site_ownership` (migration 0026), so that
  `DELETE /v1/sites/{host}` doesn't end a verification and a host can be
  verified without site settings. The `ownership_*` columns of `sites` from
  0025 stay unread; production had no rows in them.
- Token `wrlv_` + 43 base64url characters, like the hook token.
- Statuses pending, confirmed, failing, ended; the dashboard will say
  "Ownership confirmed", never "verified", which on a verification page means
  the signature checks out.
- The file passes when one trimmed line equals the token (BOM and CRLF
  allowed), up to 64 KB, HTTPS, redirects on the same host only.
- DNS over HTTPS: Cloudflare, then Google. Split TXT strings are joined.
- A 30-day check counts a miss only when the method that confirmed last gave a
  definite answer; without an answer it retries daily and counts after 7 days.
  A check the owner starts never counts a miss.
- Limits: 10 hosts per account, 10 owner checks per host per hour, no ports.
- Found on the way: `deleteTenantRows` didn't delete `sites` rows, which
  reference `tenants`, so deleting an account with site settings would have
  failed. Both tables are deleted now.
- The emails for failing and ended checks come with the notification type of
  the public history PRs.
