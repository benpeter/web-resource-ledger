# Decisions

- The line gets `  HTTP <status>` after the version when the status is 400
  or above, the same rule as the dashboard's Recent changes. Other lines are
  unchanged, so tools that parse them by position see the same fields first.
