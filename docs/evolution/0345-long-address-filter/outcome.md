# Outcome

Built 2026-12-25 on `fix/long-address-filter`. Tests first (b317ca42), then the
fix.

## What works

- `GET /v1/captures?url=` finds addresses of 49, 50, 51, 300 and 2048 characters,
  and addresses with `%` and `_`. MCP `list_captures` uses the same query.
- "Compare with another capture" uses this filter, so it works for these pages.
- The list of the own account only, as before. A test covers it for this filter.

## The same limit elsewhere

- No other LIKE in `src`, `scripts` or `migrations`.
- GLOB has the same limit. It is used in CHECK constraints only, with fixed
  patterns. The longest has 31 characters.
- Two tests use LIKE with a short fixed pattern.

## Backlog changes

None.
