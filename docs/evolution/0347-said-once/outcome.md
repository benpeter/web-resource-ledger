# Outcome

Built 2026-12-25 on `fix/said-once`. Tests first (156ec769), then the code.

## What works

- The page of a running capture says "Capturing." once and then "Capture complete."
  or "Capture failed." once. The seconds are on the screen only.
- Added and removed lines of the HTML comparison have the hidden words the text
  comparison has.
- The focus is on something sensible after the six actions, also when one fails.
- Typing the name of a schedule changes nothing in the cost and the next runs.
- The heading and the browser tab of a capture's page have the page's title or its
  address. The buttons that revoke keys have the names of the keys.
- "New case" on a capture adds that capture and says so. The box for the captures of
  the last 24 hours is left out when that capture is the only one.
- 13 emails have an `h1`, lists have a heading per page or site.
- Wrong, cut off and unknown verification links open a page in a browser, on both
  hosts.

## Checked in Chromium

With the keyboard, on a local Worker: Revoke, Create schedule (refused, there was no
DNS), Delete schedule, Capture all and Make report left the focus where the decisions
say. Opening a running capture wrote "Capturing." and "Capture complete." into the live
region, once each. 17 letters typed into the name of a schedule wrote nothing into the
two regions of the cost. The page of a capture with a long address is 320 px wide at
320 px.

## Left as it is

- "New case" is on the page of a capture only for an account without a case, as before.
- Nobody has listened to this with a screen reader. The tests read what the page writes
  into live regions and where the focus is.

## Backlog changes

None.
