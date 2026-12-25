# Prompt

Two people came to WRL for posts and profiles on X, saw four or five captures fail, and
left. WRL can already sign a file of their own, such as a screenshot. That was hidden
under "Chat exports", app "Other". Three persona testers found it by accident at the end
of their test (own-browser 2, 4, 5, 6; osint 2, 3; brand-protection 2, 14; paralegal 14).

1. `webpage` as a value of `tool` in `POST /v1/records`, and "Web page (screenshot, PDF,
   HTML)" in the form. The address and the time the page was seen can be typed in. WRL
   still gets hashes only, never a file.
2. A better name than "Chat exports" for the menu, the page, the docs navigation,
   llms.txt and the MCP texts. The addresses stay.
3. A signed statement of its own for `webpage`, which the verifier shows first. It never
   calls the file a capture.
4. `@w-r-l/verify`: a file record starts with "Unchanged since <date>", not "Verified".
5. Where a capture can't work, the next step is on the same screen: under the address
   box, on the page of a failed capture, and in the list if it fits.
6. The page of a failed capture shows the address, the reason, "Try again" when that is
   worth it, and the way above. Today its URL line is empty.
7. X's embed is not mentioned. The owner decides that.
