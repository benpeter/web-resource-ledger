# Outcome

Built 2026-12-25 on `fix/publish-hook-paths`, on top of the merge queue. Tests
first (10865887), then the fix.

- `src/site-check.js` (`parseHookBody`) reads the lines one by one.
- `src/sites.js` answers 200, 202 or 400, for the hook and for
  `POST /v1/sites/{host}/check`. MCP `check_site` names the reasons.
- `site/content/github-actions.md` has `-c core.quotePath=false`.
  `test/github-actions-guide-sync.test.js` takes the lines out of the guide and
  runs them with bash in a repository with `preisübersicht.md` and `über uns.md`.
- Docs pages Capture on Publish and MCP, and `openapi.yaml`.

## Not checked

A workflow on GitHub itself. The lines ran on macOS with Git here, and run on
Linux in CI.

## Backlog changes

None.
