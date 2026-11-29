# Prompt

Sites PR 22 (2026-11-29): the UX review on staging found page histories that
show 21 captures of a news front page as "1 version" and a date answer that
calls an HTTP 429 page and an HTTP 200 page "the same text". Those captures
were made before change detection ran for every capture and have no text
hash. Backfill the hashes, as the UX spec planned, and stop calling
uncompared captures "the same text".
