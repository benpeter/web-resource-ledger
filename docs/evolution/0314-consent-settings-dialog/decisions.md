# Decisions

- **Why the scan missed both buttons.** They are in a bar with `position: sticky` at the
  lower edge of the dialog (`.btnBlock` in TradingView's stylesheet). The scan took the
  nearest fixed or sticky element around a button as its overlay and looked for words about
  cookies in it. The bar has none, only the two labels. Opacity, animation, `inert` and size
  had nothing to do with it.
- **A sticky bar asks the element around it, a dialog or a fixed element doesn't.** A
  newsletter dialog inside a page that is fixed to the window must not count as a cookie
  wall because the footer has the word "Cookies".
- **WRL waits up to 3 seconds more for settings to fill.** TradingView loads the content of
  the dialog after the click. One second was enough on staging, but a slow answer would have
  ended the same way.
- **Escape first, then the dialog's own close button.** Escape needs no label. The button
  has to be new since the click: a notice can have a "Close" of its own, and pressing that
  would be an answer nobody asked for.
- **After closing WRL stops.** It could accept the notice that came back. The capture then
  says `failed` and shows the page as it was, which is what the brief asks for.
- **Two German labels on top, "Nicht erlauben" and "Verwalten".** They are what
  de.tradingview.com calls its refusal and its settings. WRL knew neither and accepted all
  cookies there.
- **WRL's marks go right before the HTML is read.** The scan marks the buttons it finds
  with `data-wrl-wall`, and buttons that stay visible kept the mark in the signed HTML.
  One place in `src/capture.js` removes them for every way through the wall step.
