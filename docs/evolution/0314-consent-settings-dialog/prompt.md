# Prompt

A branch of its own after the four phases on capture quality (0306 to 0309).

On tradingview.com WRL's cookie wall step clicks "Manage". TradingView opens its settings
dialog, and WRL gives up after 2 seconds with `clicks: ["settings:Manage"]`, no route and
status `failed`. The dialog stays open over half the page (`overlayCoverage` 0.5), so the
capture is worse than without the click. Seen on staging in
`cap_bb380fe02632418898ca804ee5ef839a` (DFW), `cap_162672a6bd6e41b2a8b182564e25c114` and
`cap_fee9aaab5e5e4c33b2e8bf3e717d43a4` (SJC).

- In the stored HTML the dialog is there with all switches off and two buttons, "Save
  preferences" and "Allow all". The scan marked a link in the dialog but neither button. Find
  out why with a fixture of that dialog, not by guessing.
- Wanted: "Save preferences" is clicked, result `success`, route `settings`. If the settings
  can't be saved for another reason, close the dialog WRL opened (the Escape key or its own
  close button), so the page looks as it did before the click.
- The failing test first.
