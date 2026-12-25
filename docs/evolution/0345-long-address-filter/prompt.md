# Prompt

From the brief for builder J, persona tests, PR 1 (2026-12-25):

- `GET /v1/captures?url=...` answers HTTP 500 for addresses of 50 characters or
  more, confirmed on staging. The cause is `url LIKE ? || '%'` in `src/db.js`: D1
  allows 50 bytes in a LIKE pattern. `url_contains` uses `instr()` and works. It
  breaks "Compare with another capture" and the API filter for most real
  addresses.
- Compare without LIKE. Check what callers rely on in upper and lower case, and
  that an index is still used. `%` and `_` in the address are plain characters.
- Local D1 may not have the limit. Then the red test has to look at the SQL.
- Look for the same limit elsewhere: src, scripts, migrations.

The finding (persona "accessibility", number 3): the W3C address of 56 characters
gave "Could not load captures." on each of several tries, 49 characters worked.
