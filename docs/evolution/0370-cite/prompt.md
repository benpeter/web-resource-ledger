# Prompt

From the coordinator, 2026-12-25, after persona tests with an archivist (findings 5 and 6) and a
developer who builds a citing agent:

> A record people can cite.
>
> - The public verification page and the capture page have "Cite": title of the page, address,
>   "captured 25 December 2026, 13:51:07 UTC by Web Resource Ledger", the link to check it,
>   SHA-256 of the signed file. One plain text to copy, BibTeX and RIS as downloads or to copy,
>   whichever is less code. The words match the docs page "Cite a web page".
> - `pages.jsonl` in the WACZ says "WRL capture" for every page, so ReplayWeb.page lists 19 pages
>   with one name. The spec wants a string that describes the page: use its title, else its
>   address. New captures only; the signed content of old ones stays. Check that the published
>   verifier (npx @w-r-l/verify@latest) accepts such a file.
> - Title of the page in the CSVs that don't have it yet.

The archivist also saw "01:59 PM GMT+1" as the time on the verification page, "so a reader
elsewhere sees another clock time. I had to take UTC from the file."
