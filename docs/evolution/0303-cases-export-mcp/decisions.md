# Decisions

**ZIP files of up to 500 MB, streamed, with an exact length.** A case can hold
500 captures and a bundle can have 50 MB, so one file could be larger than a ZIP
without extensions can be, and a broken download would cost all of it. The sizes
are in D1, so the length is known before R2 is asked for the first bundle. The
files are stored without compression, because a WACZ file is a ZIP already.

**`fflate` writes the ZIP, as everywhere in WRL.** Its stream format gives every
entry two headers and a checksum after the data, which makes the length a sum of
known numbers. `FixedLengthStream` refuses more or fewer bytes than announced,
so a mistake in the sum shows up as a broken download, and the tests compare the
sum with the real file.

**A part starts at a bundle that doesn't fit any more.** Captures without a
bundle stay with the ones before them and are only lines in the CSV.

**Any range that fits into one file is accepted.** The spec allows the listed
parts only. A case that grows moves the borders of its parts, and the link a
person has open would stop working. The range goes through the same function that
makes the parts and has to give exactly one.

**A missing bundle breaks the download.** The answer has started by then, so
there is no status left to change. The client gets fewer bytes than announced:
curl ends with exit code 18, and Chromium marks the download as failed. The log
line has severity 5, because a bundle that D1 knows and R2 doesn't is lost data.
A client that leaves is no fault and gets a line of its own.

**Plain links in the dashboard.** Fetching 500 MB with a script would keep them
in memory. A link carries the session cookie but no API key, so people who are
signed in with a key get the curl command.

**The CSV has the capture time of withheld captures too.** WRL did capture them.
Only their files are closed.

**Four MCP tools, and no more.** An agent can make a case, read it and fill it.
It can't share or delete one, and it can't rename it or take captures out. The
report and the download are binary files. The tools say where a person finds
them.

**Notes in `get_case` are indented on every line.** An agent may have copied a
note from a page that wants to give it orders. The text can't pass for a line of
the tool, whatever character it uses to end a line.

**A case ID that doesn't look like one is "Case not found".** The capture tools
explain the format, because an agent types the ID there while it does something
else. Here the ID is the whole question.
