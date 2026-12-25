# Decisions

## The red test asks for a long address

The local D1 of the tests has the limit too: with the old code 49 characters
answered 200, and 50 and 51 answered 500. So the tests check the behaviour, and
no test searches the SQL for LIKE.

## instr() in the index, as url_contains does

`instr(lower(url), lower(?)) = 1` means "starts with". It stands in the same
subquery as `url_contains`, so it reads the addresses of the account from
`idx_captures_tenant_host_url` and not the rows. A test reads the query plan. The
LIKE read the rows of the whole account for the count.

A range (`url >= ? AND url < ?`) would be a direct lookup, but it tells upper from
lower case, and no index starts with `tenant_id, url`.

## Any case, as before

LIKE ignored the case of ASCII letters, and so do `lower()` and the new
condition. Hosts are stored in lower case, so an address typed as
`https://Example.com` has to go on working. The dashboard compares the exact
address itself.

## `%`, `_` and 2048 characters

The route refused `%` and `_` because they were wildcards, and more than 200
characters. They are plain characters now, so the refusals went. The limit is
that of an address that can be captured. Without this, comparing would still fail
for addresses such as `.../100%25` and `.../privacy_policy`.
