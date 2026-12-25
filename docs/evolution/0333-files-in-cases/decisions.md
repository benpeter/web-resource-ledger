# Decisions

- **A table of its own, `case_records`.** `case_items.capture_id` is NOT NULL, and SQLite can't
  drop that without copying the table. A second table also means that code that reads the
  captures of a case can't come across a file by accident. It needs migration 0040.
- **One row of numbers.** Captures and files both take the next number from
  `cases.next_item_no`, so "item 12" is one thing and is never given out twice.
- **500 together.** The limit counts both. The error keeps `limitType: "case_captures"`,
  because programs read it. Only its sentence changed.
- **Lists of their own everywhere.** `fileRecords` stands next to `captures` in the case, on the
  shared page and in `record.json`, and the download has `owner-files.csv` next to
  `captures.csv`. A program written before this finds captures only in `captures`, as before.
- **One sentence for all places**: "File supplied by the owner of the case. WRL has not seen its
  content." It is in one function (`suppliedNotice`). The label is "Your file" for the owner and
  "Supplied by the case owner" for everybody else, in blue. None of them says "Verified".
- **Deleting a record that is in a case: the dashboard asks, the API doesn't.** The question
  names the case and the item number and says that the note there goes too. An API that
  answered 409 would break programs that delete records today. They can read `cases` on the
  record before.
- **The shared page shows the hashes, not the signature files.** Nobody can download anything of
  the record there. Whoever needs to check a file asks the owner for the ZIP. The address the
  owner typed in is on the page, and the Share panel says so before the link is made.
- **The download has the signature files of each record**, the small ZIP that Your files offers
  too. The files are not in it, because WRL doesn't have them.
- **A new table for the report's PDF would be too wide**, so the files have a section after the
  captures, in the same form as an item.
- **The code is in `src/case-files.js`**, and the existing files call it. Another branch changes
  the case page, the shared page and the report at the same time.
- **The verifier counts the files in its line `Captures`.** Without that a report with a file and
  no capture would say "0 captured" and nothing else. It is part of `@w-r-l/verify` 0.10.0,
  which is not published yet.
