# The verification page says what it shows and what it can't

Task from the coordinator, 2026-12-25, after a persona test with an expert for the other side
of a dispute (findings 4 and 11, osint finding 11):

> The public verification page says in the first lines what the check shows ("unchanged since
> ...") and what it can't show, who runs WRL, how to check it yourself with the downloaded
> file, and links to the file and to one new docs page "What a WRL record can't show, and how
> to back it up". Keep "Verified" where scripts and other pages rely on it, but the first line
> has to be true for a page that answered 404. Short: a judge or a buyer reads it on a phone.
> Also say there that the file should be saved, because captures can be deleted.

> The page checks only the copy WRL stores, so somebody who was handed an altered file still
> sees "Verified". Offer "Check the file you were given": a file input whose SHA-256 the
> browser computes itself (nothing is uploaded, and the page says so) and compares. Keep the
> Content-Security-Policy strict and the page usable without JavaScript (then only the hash is
> shown, with the command to compute it). If this turns out to be more than a small change,
> leave it out and write down why. Files over a few hundred MB: say it can't be checked here
> and name the command.

The check of timestamps in `packages/verify` and the names of the authorities on the page
belong to another phase (0340), the response headers to 0342.
