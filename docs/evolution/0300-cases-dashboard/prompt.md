# Prompt

Cases, part 2 of 6 (2026-12-24): the dashboard. The API came with phase 0299.

- A view "Cases" between Captures and Sites, for sessions and API keys:
  the list, New case, and the page of a case with its captures and notes.
- New case offers the captures of the last 24 hours. Nobody plans a case before
  the first capture, so a finished sitting must be easy to turn into one.
- The page of a case updates while captures run, and an open note editor must
  survive that.
- The capture form and the list form get a select "Case", only when the account
  has a case. A new user's form stays as it is.
- `#/captures?case=...` has the case chosen in both forms.
- The page of a capture shows its cases and can add it to one.
- A prompt above the captures after 5 captures in 24 hours without a case.
- 390 and 1280 px, keyboard and screen reader.

The report, the shared page and the download get their buttons in their own
phases (0301 to 0303).
