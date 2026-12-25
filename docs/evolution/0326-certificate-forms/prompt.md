# Prompt

A tester played a senior paralegal on 2026-12-25 and could not use the certification PDF:

- Its first sentence is "I am the [TITLE/ROLE] of Web Resource Ledger", while the docs say
  that the customer's side has to sign.
- The "SHA-256 hash of the complete WACZ bundle" is the hash of something else. The file she
  downloaded has a different SHA-256.
- It says "a full-page screenshot" for pages of which the picture shows 39%, and nothing about
  an answered cookie banner, a popup over the page or an HTTP 403. The verification page says
  all of that.
- The verification address is shortened, and an address runs off the paper.

The task: two forms the user can choose from. The first and default one is for the person who
ordered the capture, with WRL's process description as an attachment marked as WRL's. The
second is for a qualified person of another kind, who is not said to be "of Web Resource
Ledger". Both have the wording of 28 U.S.C. 1746 for signers inside and outside the US. Say on
the form and in the docs that a lawyer should read it before it is signed and that WRL gives no
legal advice. Name the hash for what it is wherever the label is, and add the SHA-256 of the
file if that file is stable. Put the notes of the verification page on the certificate. Say
"full-page" only where it is so, also in TERMS.md and the docs. Nothing runs off the paper,
letter or A4.
