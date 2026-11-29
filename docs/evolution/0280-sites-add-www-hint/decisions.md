# Decisions

- When reading the default sitemap (`https://<host>/sitemap.xml`) of a host
  with exactly two labels and no `www` fails, the form adds a sentence and
  the existing "Use <name>" button with `www.<host>`. A sitemap address the
  owner typed gets no hint.
- The button now also hides and empties the sitemap field, since setting
  the host from code fires no input event.
- Hosts with more labels (docs.example.com, example.co.uk) get no hint, to
  avoid suggesting names that are unlikely to exist.
