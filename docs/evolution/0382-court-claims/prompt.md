# 0382: the website and the docs say what a capture shows, and no more

Task from the coordinating session, December 26, 2026:

> The website and the docs
>
> Everything under "Wrong today on the website and in the docs" in review.md: the "902(13) certification form" wording, the SWGDE page (main frame, user agent and the other lines), "deterministic", Article 41(3) to 24a(6), and the sentences that promise more than a capture shows ("proof", "authentic"). Then:
> - Smallest edit that makes a sentence true. The landing page stays short and keeps its tone; a claim becomes accurate, it doesn't get a disclaimer attached.
> - "10+ documented federal court cases" about Page Vault: look at Page Vault's own site. If they say it, say that they say it, with the link. If not, take the number out.
> - `landing/public/llms.txt` and the other machine-read texts say the same as the pages.
> - `packages/verify`: if its report text changes, bump it to the next patch version with a line in its CHANGELOG, in its own commit. The coordinator publishes it.
> - The top-level CHANGELOG also misses a line for #691 (live today): an address that doesn't exist on the website or in the docs now shows a page with links instead of an empty one. Add it in the form of the lines around it.
> - After the edits, search the whole repo again (without src/vendor and docs/evolution) for 902, "certif", "tamper", "proof", "prove", "authentic", "deterministic", "41(3)", so that no sibling of a corrected sentence stays behind.
