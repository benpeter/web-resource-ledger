# Prompt

Sites PR 52 (2026-11-29): a live test pressed the state-changing buttons on
staging. P1: the site page froze on "Capturing" once the check had read the
sitemap; saving Settings with the daily check on started a check within
minutes while the page said only "Saved."; "Set up this site" offered no
button when every page was captured already. P2: "within about a minute"
when the last check was under 5 minutes old (it ran after 4 min 51 s); Add a
site kept the sitemap address of the host tried before; "2 captured" in the
last check line meant two captures started, both failed; Settings kept the
old "Kept current" line after the hook was created or turned off.
