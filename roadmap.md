# Database tasks

- [x] Verify the store seed is already present: 1,456 stores. Do not rerun the seed batches.
- [x] Apply the suburb/postcode enrichment SQL using the migration tool: 1,147 stores updated, confirmed against the migration transaction; three guarded updates made no change.

No application-code, publishing, or deployment changes. The migration tool generated its own migration files and supporting dependencies.
