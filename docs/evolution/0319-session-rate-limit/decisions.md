# Decisions

## Count reads per session, on a limiter that is there

`GET /auth/session`, `GET /v1/account/*` and `POST /auth/logout` with a session
cookie that WRL signed are counted on `VERIFY_RATE_LIMITER` under
`session:<hash of the session ID>`: 60 a minute. The Link Rot Checker already
uses this binding with a key of its own, so there is no new binding, no KV write
and nothing to configure on staging.

## Why this is safe

- The signature is checked before the limit and needs no database. A cookie
  that somebody made up falls back to the 10 a minute per IP address, so it
  can't be used to load D1 or to guess sessions.
- A signed cookie comes only from a sign-in, and sign-ins count per IP address.
  Each cookie has 60 requests a minute, also from many addresses.
- A cookie of a session that has ended or expired still has a valid signature.
  It gets 60 answers "not signed in" a minute, one D1 read each. The capture
  routes already allow that without any limit.
- The key is the session ID, not the whole cookie, so changing other parts of
  the cookie header doesn't open a new counter.
- A request with an `Authorization` header counts per IP address as before, so a
  session can't be used to try API keys faster.
- Everything that sends mail, changes the account or talks to Stripe keeps the
  10 a minute per IP address.

Per tenant, as the brief suggested, would need the D1 lookup before the limit.
Per session does the same job without it.

## Signing out counts per session too

It sends nothing and guesses nothing, and a person on a shared computer has to
be able to do it at any time.

## An error is not "signed out"

Three more places answered "nobody is signed in" when WRL could not look:

- `GET /auth/session` answered `authenticated: false` when D1 failed. It answers
  500 now.
- The capture, case, crawl, record, schedule and site routes tried the API key
  after a failed session lookup and answered 401, and a 401 shows the sign-in
  form. They answer 500 now.
- The dashboard took every failed session check for "not signed in".

A browser that signed in with an API key goes on without the session check, as
before.

## Waiting page

There is no page to keep at the start, because the dashboard draws nothing
before it knows who is signed in. So the waiting page says what is wrong, counts
down and opens the address the user wanted. After a 429 it waits as long as
`Retry-After` says. Otherwise it waits 5 seconds, then 10, 20 and so on up to a
minute. The countdown is outside of the live region, because a screen reader
would read every second.

`apiFetch` doesn't repeat requests by itself. The captures list gets that in
phase 0317, and the other views have a message and keep what was typed.
