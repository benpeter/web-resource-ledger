# Decisions

- Chromium starts the move from http to https as a new main-frame
  navigation, which the route handler compared by origin and blocked. An
  HTTP redirect inside the same request is not seen there, which is why a
  301 to another host was followed while the scheme upgrade was not.
- `allowsMainFrameNavigation(targetUrl, navUrl)` keeps the origin rule and
  adds one case: target `http:`, navigation `https:`, same host name, no
  explicit port on either. The host name was validated before the capture,
  so the upgrade reaches the same site. Other host names (also www),
  downgrades and other ports stay blocked.
- Captures of https URLs go through the same comparison as before, so the
  staging autoconsent battery (all https) is not rerun; one `http://`
  capture on staging after the deploy checks the change.
