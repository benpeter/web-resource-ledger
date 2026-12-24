# Outcome

A capture, a batch, a schedule or a site can ask for a qualified (eIDAS)
timestamp or skip it, and the more specific choice wins over the account setting.

- `src/qualified-timestamp.js` checks the value for every route and tool.
- Migration `0030_qualified_timestamp_choice.sql`: `schedules.qualified_timestamp`,
  `sites.qualified_timestamp`, `sites.check_request_qualified`.
- `src/ui/ui-qualified.js`: the select with three states on the capture form, the
  list import, the schedule forms and the site settings.
- MCP: `qualified_timestamp` on five tools.
- Tests: `test/eidas-per-capture.test.js`, `test/ui-qualified.test.js`.

The review before the merge found one bug: the page history never read the
site's settings, so its Capture button sent the choice of the site opened
before it, or none. For a site set to Never that could have been a paid
timestamp. `mountPageHistory` now reads the settings together with the history.

## Backlog changes

None. The Billing page showed nothing for a choice below the account; phase 0286
fixed that.
