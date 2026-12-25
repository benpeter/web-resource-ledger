# Prompt

> PR 1: `feat/case-warnings` (0322): the list says what is wrong with a capture
>
> - One function turns a capture record into short labels in plain words, shown next to
>   "Complete": HTTP error status such as 403 or 404; login asked for; something covered the
>   page; the screenshot shows only the top of the page; partial capture.
> - Use it in the captures list, the owner's capture page, the case page, the shared page of a
>   case, the case report (PDF and its files) and the CSV. The top of a case says how many
>   captures have a warning.
> - The case page, the shared page and the report also show the title of the page and the
>   place. Store the title at capture time if that is cheap. No backfill job.
> - Percent-encoded addresses are shown readable where it is safe. Links, CSV and signed files
>   keep the exact address. Mind host names that look like another.
> - "Include my description and notes" in Make report is off by default, as on the share link.

The brief comes from tests by people in roles. A brand protection manager saw a green
"Complete" on an eBay block page, a researcher sent a shared page with bare `%D9%85...`
addresses, and a paralegal had "Attorney work product" notes on page 1 of a report she meant
to serve.
