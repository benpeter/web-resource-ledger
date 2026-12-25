# Decisions

- **The quote answer is made on the server.** The rest of the verification page is made by its
  script. The quote section is in the HTML, so it is there without JavaScript.
- **White space is dropped, not evened out.** WRL's page text has a space where a tag ended, so
  "a month." can be "a month ." there. A quote copied from a browser would fail on it. Without
  any white space both are the same.
- **Apostrophes are ignored with the quotation marks.** Typesetting changes both, and the
  characters are the same. "its" is found for "it's"; the page shows the words as they are.
- **A quote starts and ends between words, for scripts that have spaces.** Otherwise "legal to
  sell" would be found in "illegal to sell", and €24 in €240.
- **Case counts.** Ignoring it wasn't asked for, and a quote with other capitals is not the
  quote.
- **1,000 characters.** In UTF-8 and percent encoding that is up to 9 KB in an address, below the
  limits of browsers and Cloudflare.
- **Nothing with a quote is cached.** The verification page is cached for a day and isn't purged
  when a capture is deleted. An answer with words of the page must not outlive it.
- **The text comes from the text artifact, or from the HTML artifact of an older capture**, as the
  screenshot on the same page comes from its artifact. When the bundle doesn't verify, the quote
  section says not to rely on the text.
- **`check_quote` is a tool of its own.** As a parameter of `verify_capture` a model would have to
  read two answers in one.
- **It needs a capture of the account**, like all tools that take a capture ID.
- **A quote in a case note is the first passage of three or more words in quotation marks.** The
  API gives the address as `quoteUrl`, so the dashboard, MCP and the shared page use one rule.
  The case report has no link: it is a signed file, and the note is in it as typed.
- **The form on the page is a plain GET form.** The page's policy allowed no form before; it
  allows forms to its own origin now.
