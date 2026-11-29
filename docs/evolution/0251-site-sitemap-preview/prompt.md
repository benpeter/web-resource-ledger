# Prompt

Sites PR 32 (2026-11-29): docs review code note 3. Add a site counted pages
through `POST /v1/sitemap`, which reads 10 child sitemaps, keeps 200 URLs and
counts URLs of other hosts in `total`; a check reads 50 child sitemaps and
5,000 URLs of the site host. For a large sitemap index the page count, the
cost line and the first run were quoted too low.
