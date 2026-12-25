# Prompt

From the brief for builder J, persona tests, PR 2 (2026-12-25):

- With a long email address "Sign out" covers "Captures" and "Crawls" at 320 to
  390 px and "Docs" is above the screen. Shorten the name with an ellipsis (full
  name in title or in a menu), keep every link reachable at 320 px. Long capture
  IDs and addresses wrap.
- The focused control hides behind the fixed header with Shift+Tab:
  scroll-padding-top.
- Field, select and secondary button borders at 3:1; the three texts under 4.5:1.
- Test in Chromium at 320, 390, 640 and 1280 px with a 45-character email
  address: no overlap (elementFromPoint in the middle of each link is that link).

Findings: persona "accessibility" 4, 9 and 10, "compliance" 15,
"brand-protection" 18.
