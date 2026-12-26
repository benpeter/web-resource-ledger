# Decisions

## Where the list came from

An AI agent in the role of a lawyer read the site, the docs and the two court forms and
listed sentences that are wrong or too strong. No licensed attorney did, and no text says
otherwise. Each sentence was read again in its file, compared with the code, and changed
only when the finding held.

## The two forms have names

The site and the docs called both PDF forms a certification for Rule 902(13). The default
one is a declaration of the person who ordered the capture. All texts now use the two
names the forms have since 0381, also `llms.txt`, `src/mcp.js`, `openapi.yaml` and the
README, because an agent repeats what it reads there.

## What a capture shows

The signature and the timestamp show that a record has not changed and how old it is. They
don't show what the site sent to somebody else, and whether a page is authentic is for the
court. Sentences that said "proof of authenticity", "deterministic", "no human in the chain
of custody" or "the evidence speaks for itself" say the smaller thing now.

The headline "Web evidence you can prove." stays. It is about the evidence, and the
sentence under it says what can be checked.

"Tamper-evident" stays too: a change to a signed record is noticed.

## Article 41(3) is Article 24a(6)

Regulation (EU) 2024/1183 deleted Article 41(3) of the eIDAS Regulation. That a qualified
timestamp of one member state counts in all others is in Article 24a(6) of the text of
18 October 2024. The rule is the same, the number was wrong in three places.

## Page Vault

Page Vault's own site names about ten federal cases and gives no "10+". It says its captures
were used, not that they were admitted. The number and the word are gone, and the pages say
that Page Vault says so, with a link to its list. The case in the review in which a court
kept Page Vault captures out is not mentioned: it was about what the pages said.

## The report of `@w-r-l/verify`

`--legal` said that the report supports authentication under Rule 901(b)(9). That rule asks
how the exhibit was made, and the report says how the file was checked. The sentence now
says what the report describes and what it doesn't.
The same report exists for file records and case reports, so the sentence depends on what
was checked. A page is mentioned only for a capture.

"Cryptographic verification is deterministic" stays in that report. It is about the check,
which gives the same result for the same file.

## Two more sentences than the review had

- "WRL preserves the original with cryptographic proof of when it was captured": WRL keeps
  a copy, and the timestamp is an independent one.
- "They can confirm [...] the timestamp is authentic", about the verification link: the page
  shows when the authority timestamped the record. The certificates of the authority are
  checked by `npx @w-r-l/verify`, not by the page.

## Left as it is

- `security/dpa.md` ("authentic", "proof of capture time"): the Data Processing Agreement is
  a contract and another phase works on it.
- `docs/MVP.md`, `docs/INTERNALS.md` and `docs/history` are records of older work.
- `docs.webresourceledger.com/architecture/` and the terms say "tamper" in the sense above.
