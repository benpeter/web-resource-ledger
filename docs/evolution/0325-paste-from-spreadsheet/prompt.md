# Prompt

From the persona tests of 2026-12-25 (OSINT investigator, findings 8, 10 and 15).

1. Rows pasted from Excel or Google Sheets have tabs between the cells. WRL glued the cells
   together and captured addresses that don't exist. Split at tabs, take the cell that is an
   address, and when the list goes into a case put the other cells into the note of that
   capture. A line that has a space inside the address is not captured without asking.
2. The warning about sites that refuse WRL or ask for a login appears only for one typed
   address, and only for X and Telegram. Use one table (`src/site-note.js`) for what
   docs/limits says about each site, show it in both boxes, and for a list say which lines are
   affected before they are sent.
3. For `t.me/channel/123` and `t.me/s/channel/123` the address that shows exactly this post is
   `https://t.me/channel/123?embed=1&mode=tme`. Suggest that one and correct the row in the
   docs. Don't rewrite addresses without the user's OK.
