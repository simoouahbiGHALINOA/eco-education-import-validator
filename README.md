# ECO Education Import Validator

Strict TypeScript HTTP service for validating education CSV batches before import. The validator reports row and field diagnostics; it never stores or imports submitted data.

## Requirements and commands

Node.js 22 or later.

```powershell
npm ci
npm run check
npm run lint
npm test
npm run build
npm start
```

The server binds to `127.0.0.1:4173` by default. Set `PORT` to change the port.

## API

- `GET /health` — liveness check.
- `GET /` — supported entities and endpoint metadata.
- `POST /validate` — validates a CSV document.

```json
{
  "entity": "students",
  "csv": "studentId,firstName,lastName,email,cohortId,enrolledAt\nS-100,Ada,Lovelace,ada@example.org,C-10,2026-09-01"
}
```

Entities and exact columns:

| Entity | Columns |
| --- | --- |
| `students` | `studentId,firstName,lastName,email,cohortId,enrolledAt` |
| `courses` | `courseId,title,cohortId,startsOn,endsOn` |
| `assessments` | `assessmentId,studentId,courseId,score,maxScore,submittedAt` |

Dates use `YYYY-MM-DD`; assessment scores must be non-negative and no greater than a positive `maxScore`. The JSON request body is capped just above 1 MiB and CSV content at 1 MiB. A maximum of 5,000 data rows is processed. Validation errors are returned as diagnostics with record row numbers (header is row 1), field names when applicable, stable error codes, and human-readable messages. A syntactically valid request returns HTTP 200 even if its CSV contains data diagnostics; malformed request JSON/shape returns 400 and oversized requests return 413.

Example:

```powershell
'{"entity":"students","csv":"studentId,firstName,lastName,email,cohortId,enrolledAt`nS-1,Ada,Lovelace,ada@example.org,C-1,2026-09-01"}' |
  curl.exe -sS -H "Content-Type: application/json" --data-binary "@-" http://127.0.0.1:4173/validate
```

## Scope and privacy

This service is a preflight validator, not a student information system. It has no database, does not persist CSV contents, and logs no record data. Deploy behind authentication and transport security before exposing it beyond a trusted local network.

See [architecture](docs/architecture.md) for parsing and validation boundaries.
