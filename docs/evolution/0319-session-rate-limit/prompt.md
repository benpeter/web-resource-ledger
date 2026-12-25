# Prompt

From the brief for builder B, persona tests, PR 1 (2026-12-25):

- Opening about seven capture pages in a row showed the sign-in form, because
  `/auth/session` answered 429. `AUTH_RATE_LIMITER` (10 a minute per IP address)
  is shared by sign-in, account, billing, unsubscribe and the session check, so
  an office behind one address hits it quickly. The limit is there for sign-in
  attempts and mail. Reading your own session or account with a valid session
  cookie shouldn't use it up. Choose the smallest safe design, keep a limit on
  requests without a valid session, and write down why it is safe.
- The dashboard never shows the sign-in form for an answer other than 401. For
  429, 5xx and network errors it keeps the page, tries again and says what it
  does.
- Go through the other calls the dashboard makes at start and on each view:
  which limits do they count against, and what does the page do on 429? Fix what
  would lose a user's work or show a wrong state; list the rest.

The finding (persona "returning", number 4): the seventh capture page in 16
seconds showed "Sign in with GitHub", and a minute later the user was in again
without signing in.
