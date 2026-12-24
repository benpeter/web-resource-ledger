# Prompt

Last of four phases that fix findings of the capture quality audit of 24 December
2026 (private backlog item 16).

Files up to 25 MB instead of 10 MB. Measure the Worker's memory with a 25 MB PDF
through the whole pipeline: fetch, hash, WACZ, R2. A Worker has 128 MB per isolate, and
one isolate can hold more than one capture at a time. If 25 MB doesn't fit safely, pick
the largest limit that does, or stream, and say what was measured. Update `limits.md`,
`openapi.yaml`, the error text and every page that names 10 MB.
