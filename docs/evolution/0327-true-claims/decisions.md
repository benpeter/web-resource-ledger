# Decisions

- **webresourceledger.com is the address of the terms.** People read them there, and the
  dashboard's footer already linked it. `TERMS.md` and `CONTENT-POLICY.md` stay in the
  repository as the text the pages are checked against (`test/ui-links-sync.test.js`). The
  alternative, linking GitHub everywhere, shows a person a source file.
- **The effective date is 2026-12-25.** The terms say that the date is the one of the latest
  revision, and phase 0326 changed how they describe the screenshot. It had left the date
  alone. No right or duty changes, so nobody is asked to accept again. New accounts record
  the new date.
- **`hello@webresourceledger.com` for abuse reports.** `CONTENT-POLICY.md` still had the
  personal address, although the other pages were changed in an earlier phase.
- **What one has to take WRL's word for is said next to what one doesn't.** Integrity and time
  can be checked by anyone. That WRL's browser recorded what it received can't, whichever tool
  made the capture. The home page and the legal guide say both.
- **`npm install -g`, not `npx`, for the check without a network.** `npx @w-r-l/verify@latest`
  asks the npm registry first and hangs without a network. The installed `wrl-verify` with
  `--key-file` passed with the network blocked.
- **The READMEs give the key's ID where the server knows it.** The report and the crawl list
  are signed with the current key. A download of bundles can have captures signed with older
  ones, so its README says where the ID is.
- **Section 8.1.1 of the SWGDE guide is "not applicable".** It is about the interface of the
  captured platform. WRL is mapped to 8.1.2 and 8.1.3, and three other rows went from "fully"
  to "partly" because the table below them said so already. The page says that it was wrong.
- **No list of places.** WRL doesn't choose the place, so the docs say "usually in the United
  States, sometimes in another country", and each capture says where it ran.
- **The run times say what starts, not what is done.** The code starts at most 10 pages a
  minute for an account and captures at most 20 pages of schedules and crawls at a time over
  all accounts (`RUN_SLOTS`). A promise of when a list is done can't be kept.
