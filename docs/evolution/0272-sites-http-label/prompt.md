# Prompt

Live test on staging (2026-11-29, P2-6): after a hook call with
`https://yaml.org/about/` and `http://yaml.org/about/`, the tree had two rows
both labelled "/about/", "Needs attention" listed a failed "/about/" while
"/about/" was on record, the http page's history heading said
"yaml.org/about/", and MCP `list_site_pages` printed "/about/ [failed]" and
"/about/ [on_record]".
