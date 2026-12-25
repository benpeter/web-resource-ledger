# Decisions

- **One function makes the citation for both pages** (`src/citation.js`). The dashboard takes its
  source, the verification page calls it. `test/citation-sync.test.js` compares the example on the
  docs page "Cite a web page" with what the function returns, so the three can't drift apart.
- **The verification page makes it on the server.** The text and both files are there without a
  script. Only the button **Copy** needs one, and it is hidden until the script runs.
- **BibTeX and RIS as downloads, with `data:` links.** That is less code than copying, needs no
  new route, and a reference manager imports a file anyway.
- **At the end of the verification page, closed.** Most people who open the page want to know
  whether the record is genuine. It is above "Check the file you were given".
- **Only for a verified record that has a signed file.** Without one there is no hash to cite.
  When the check in the browser fails, the citation goes away together with the file check.
- **The title comes from the database, not from the bundle.** The bundle of an old capture says
  "WRL capture". Captures from before titles were kept are cited by their address.
- **`pages.jsonl`: the title, else the address.** The spec asks for a string that describes the
  page. The title is worked out before signing now. Old bundles stay as they are.
- **The title of a capture that a security check holds back is null** in the lists, like its files.
- **The new CSV column is the last one**, so a script that reads columns by number still works.
  The crawl and the history call it `title`, the list of pages `latest_title`, next to
  `latest_status`.
- **Every CSV of the dashboard starts with a byte order mark now.** Excel shows a Russian or
  Greek title as garbage without it. The case list had it already. A script that reads the first
  column by name has to skip the mark, so the changelog says so.
- **All times on the verification page in UTC.** The archivist saw "01:59 PM GMT+1" and took the
  time from the file instead. A citation in UTC next to a time in another zone looks like an error.

## Not done

- No choice of citation styles (APA, MLA, Bluebook). Reference managers make those from the files.
- No citation in the API or MCP. The docs page has the few lines that make one from the API answer.
