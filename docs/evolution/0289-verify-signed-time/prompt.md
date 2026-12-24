# Prompt

Found while building phase 0295: the verifier shows `signedData.created` as the
signing time of a capture, and the signature does not cover that field. A ZIP
with two entries of the same name is checked on the later one, while another
program may open the first.

Fix both before `@w-r-l/verify` 0.7.0 is published.
