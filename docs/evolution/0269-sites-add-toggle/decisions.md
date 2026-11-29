# Decisions

- The `<summary>` keeps its button look and changes its text on the
  details `toggle` event: "Add a site" closed, "Close the form" open. Text
  says what the next press does, which a rotating arrow on a filled button
  would not. The event also fires when "Set up this site" opens the form
  with the host filled in.
- The intro gets its own class with a bottom margin of `--space-3`.
