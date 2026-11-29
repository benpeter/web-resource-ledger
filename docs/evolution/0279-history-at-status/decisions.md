# Decisions

- `at.before` and `at.after` gain `httpStatus` (optional in
  `PageHistoryPoint`), taken from the same capture row as the version list.
- MCP describes a capture with a status of 400 or above as "error answer
  HTTP <status>" inside the version parentheses; other captures read as
  before.
