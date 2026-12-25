# Prompt

PR 2 of the brief for builder E, "the picture shows the whole page" (2026-12-25):

> ## PR 2, branch feat/long-pages (0330): further pictures below 8,000 px
>
> - The reason for 8,000 px is the browser's texture limit at 2x scale, not a law. Take further pictures of the next 8,000 px (and the next) until the page ends or a limit. Work out the limit from time, memory and storage and propose it with numbers (5 pictures = 40,000 px may be enough; pages in the reports had 20,694, 27,846, 35,802 and 62,902 px).
> - Each picture is stored in the WACZ, listed in the signed data, and shown below the first on the verification page, in the dashboard and in the API. Additive fields and artifact names, openapi.yaml, MCP. The first picture stays as it is.
> - `screenshotClipped` and its sentence cover all pictures.
> - The published verifier has to accept the new bundles without a new version.
> - Watch memory (128 MB per isolate) and the 32 MiB message limit of the browser: one picture at a time, written out before the next.
> - Measure the capture time before and after on staging (p50).
> - Builder C makes PDF pages from the pictures: say in the report how to read the list.
