# Prompt

- `/v1/verify/{id}?quote=...`: the public page says "This text is in the captured page" and shows it with some words around it, or "not found". Compare without regard to white space, quotation marks and line breaks; say so. JSON has the same. A quote is user input: length limit, escaped, no fetch, works without JavaScript if the page does.
- MCP `check_quote` (or a parameter of verify_capture if that is simpler for a model). A note in a case that contains a quote: a link to the page with that quote is enough.
- Docs: a page "Cite a web page" for agents with one example of about 40 lines, and for people: copy link with quote.
