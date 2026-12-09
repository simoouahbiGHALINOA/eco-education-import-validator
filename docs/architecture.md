# Architecture: CSV import validation

## Request path

`src/server.ts` provides a small Node HTTP adapter. It bounds JSON body reads, checks the request shape, and delegates to the pure `validateCsv` function in `src/validator.ts`. The validator enforces the CSV byte/row ceilings, parses quoted fields, checks the entity-specific header schema, validates each record, and returns a structured `ValidationResult`. It has no storage or external service dependencies.

## Contracts

The three entity schemas are deliberately explicit. Diagnostics identify the CSV record index (header row is 1), optional field, stable code, and message. A row is counted as accepted only when all its cells and field values pass validation. Empty rows are ignored. Unknown or repeated columns are rejected to prevent silent data loss and ambiguous mappings.

## Limits and failure behavior

- Maximum CSV content: 1 MiB UTF-8.
- Maximum data records: 5,000.
- Request body cap: CSV cap plus a small JSON envelope allowance.
- Bad JSON or request shape: HTTP 400; oversized request: HTTP 413.
- Well-formed validation requests: HTTP 200 with `valid`, counts, and diagnostics.

No uploaded values are written to disk, included in logs, or returned in diagnostics. The service validates syntax and field-level rules only; referential integrity, authorization, duplicate detection across historical imports, and persistence belong to a downstream importer.

## Verification

`npm run check` type-checks without emitting. `npm run lint` checks TypeScript and test code. `npm test` builds and exercises the validator and HTTP adapter using Node's built-in test runner.
