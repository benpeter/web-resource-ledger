# Prompt

Live test on staging (2026-11-29, P1-4): no `http://` page could be
captured. 5 of 5 failed with "Could not navigate to the target URL. WRL
tried 4 times." Coralogix for cap_fd597256e1054228a4c970bc76454f71 shows
`render.default.cross_domain_blocked` with `url` http://example.com/ and
`blockedUrl` https://example.com/, then `net::ERR_BLOCKED_BY_CLIENT`.
securitytxt.org's sitemap lists only http addresses, so every page failed.
