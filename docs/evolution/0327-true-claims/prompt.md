# Prompt

Texts that are not so, found by testers on 2026-12-25:

- The links in "I agree to the Terms of Service and Content Policy" (dashboard) lead to 404 on api.webresourceledger.com. Find every link in src/ui and src/email that points to a host where it doesn't exist.
- "All browsers are in the United States": captures ran in Munich on staging on 2026-12-25. Query nothing yourself; the coordinator checked production: usually in the United States, sometimes in another country; each capture says where.
- docs/security/swgde-compliance: section 8.1.1 of the SWGDE document is about the API of the captured site, not of the tool. Read the document (link in the paralegal report) and map WRL to what fits.
- Landing page and legal docs: 902(13) and 902(14) both, for what each is for; the written notice of 902(11) that also applies to 902(13) and (14).
- "Who captures: Your software, through the API or MCP server" and "Submit the URL to WRL's capture API": people can use the dashboard. Go through the landing page, /compare/ and the use-case pages for sentences that read as if only software can use WRL.
- Verification without WRL: `--key-file` exists and works without network, and no docs page says it. Put it into docs/verification and both READMEs in the downloads: save the key today, its address, its ID, the command.
- "a list of 25 URLs takes about three minutes": check it against how the queue starts captures now and correct it.
