# Decisions

- Two methods in one check: the file `/.well-known/wrl-site-verification.txt`
  first, then a TXT record at `_wrl.{host}` through DNS over HTTPS
  (cloudflare-dns.com). The UX spec's third method, a meta tag, is left out.
- The file is fetched through `validateUrl` like captures; a redirect is
  followed only on the same host, so the owner of `www.example.com` can't
  prove `example.com` through the bare domain's redirect.
- The file may contain other text; a TXT record must equal the token.
- One token per account and site, shown in the settings (it is published
  anyway). Two accounts can both prove the same site.
- Rechecks every 30 days, daily after a miss, proof dropped after three misses
  in a row. An unverified site is never rechecked by the cron.
- No dashboard, MCP or email yet: they come with the public page history,
  whose spec is being written alongside.
