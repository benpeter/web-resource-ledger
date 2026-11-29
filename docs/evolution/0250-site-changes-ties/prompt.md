# Prompt

Sites PR 31 (2026-11-29): docs review code note 7. `/changes` paged by time
alone: `nextBefore` is the time of the last row and the next page asks for
earlier times, so a second change with the same millisecond at a page
boundary was skipped.
