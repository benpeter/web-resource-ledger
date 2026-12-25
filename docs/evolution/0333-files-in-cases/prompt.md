# Prompt

Builder F, second PR of the brief "a way out when a site refuses WRL" (2026-12-25):

> - A case can hold a file record as an item with its own number and note. Everywhere it is marked as "file supplied by the owner of the case, WRL has not seen its content": case page, shared page, report, CSV, bundles. It isn't mixed up with captures: own label, own color or icon, no "Verified". It counts against the limit of the case.
> - Adding from the form ("put it into this case"), from the record's row, and through the API and MCP (additive). Deleting a record that is in a case: the case says so, or the deletion asks first; decide.
> - Tenant checks on every new query, with tests: a record of another account can't be added to a case, a shared case shows only what its owner put in.
> - Builder C changes the case page, the shared page and the report at the same time (branches feat/case-warnings and feat/case-exhibits). Put your code into functions of your own and expect the coordinator to merge.
