# Decisions

- `sites_pathLabel` names "/" "/ (home page)" in the tree and in Recent
  changes; the aria-label keeps the full URL.
- After one capture: "Reload the page in about a minute to see it." (no
  polling: the site page and history have no capture poll yet).
- `sites_checkStartedText(onSettings)`: the site page keeps "This page
  updates by itself." (it polls); Settings says "Open the site's page to
  follow it." Both say "within about a minute".
- `overflow-wrap: anywhere` on `.captures-heading` and `.diff-h1`.
