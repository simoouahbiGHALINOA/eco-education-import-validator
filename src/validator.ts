export const MAX_CSV_BYTES = 1_048_576;
export const MAX_DATA_ROWS = 5_000;

export type Entity = "students" | "courses" | "assessments";
export type Diagnostic = {
  row: number;
  field?: string;
  code: string;
  message: string;
};
export type ValidationResult = {
  entity: Entity | null;
  valid: boolean;
  rowsRead: number;
  acceptedRows: number;
  diagnostics: Diagnostic[];
  limits: { maxBytes: number; maxRows: number };
};

const schemas: Record<Entity, readonly string[]> = {
  students: ["studentId", "firstName", "lastName", "email", "cohortId", "enrolledAt"],
  courses: ["courseId", "title", "cohortId", "startsOn", "endsOn"],
  assessments: ["assessmentId", "studentId", "courseId", "score", "maxScore", "submittedAt"],
};

type ParsedCsv = { records: string[][]; diagnostics: Diagnostic[] };

function parseCsv(source: string): ParsedCsv {
  const records: string[][] = [];
  const diagnostics: Diagnostic[] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;
  let afterQuote = false;
  let malformed = false;
  const text = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;

  const endField = (): void => {
    record.push(field);
    field = "";
    afterQuote = false;
  };
  const endRecord = (): void => {
    endField();
    records.push(record);
    record = [];
  };

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
          afterQuote = true;
        }
      } else {
        field += character;
      }
      continue;
    }
    if (afterQuote && character !== "," && character !== "\r" && character !== "\n" && character !== " " && character !== "\t") {
      malformed = true;
    }
    if (character === '"' && field.length === 0 && !afterQuote) {
      quoted = true;
    } else if (character === ",") {
      endField();
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      endRecord();
    } else if (!afterQuote) {
      field += character;
    }
  }
  if (quoted) malformed = true;
  if (field.length > 0 || record.length > 0 || (text.length > 0 && !text.endsWith("\n") && !text.endsWith("\r"))) {
    endRecord();
  }
  if (malformed) diagnostics.push({ row: 1, code: "CSV_SYNTAX", message: "CSV contains malformed quoting" });
  return { records, diagnostics };
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function addRequired(
  diagnostics: Diagnostic[],
  row: number,
  field: string,
  value: string,
): boolean {
  if (value.trim().length > 0) return true;
  diagnostics.push({ row, field, code: "REQUIRED", message: `${field} is required` });
  return false;
}

function validateRecord(
  entity: Entity,
  values: Map<string, string>,
  row: number,
  diagnostics: Diagnostic[],
): boolean {
  const before = diagnostics.length;
  const get = (field: string): string => (values.get(field) ?? "").trim();
  const required = (field: string): string => {
    const value = get(field);
    addRequired(diagnostics, row, field, value);
    return value;
  };

  if (entity === "students") {
    required("studentId");
    required("firstName");
    required("lastName");
    const email = required("email");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      diagnostics.push({ row, field: "email", code: "INVALID_EMAIL", message: "email must be a valid address" });
    }
    required("cohortId");
    const enrolledAt = required("enrolledAt");
    if (enrolledAt && !isIsoDate(enrolledAt)) {
      diagnostics.push({ row, field: "enrolledAt", code: "INVALID_DATE", message: "enrolledAt must use YYYY-MM-DD" });
    }
  } else if (entity === "courses") {
    required("courseId");
    required("title");
    required("cohortId");
    const startsOn = required("startsOn");
    const endsOn = required("endsOn");
    if (startsOn && !isIsoDate(startsOn)) {
      diagnostics.push({ row, field: "startsOn", code: "INVALID_DATE", message: "startsOn must use YYYY-MM-DD" });
    }
    if (endsOn && !isIsoDate(endsOn)) {
      diagnostics.push({ row, field: "endsOn", code: "INVALID_DATE", message: "endsOn must use YYYY-MM-DD" });
    }
    if (isIsoDate(startsOn) && isIsoDate(endsOn) && endsOn < startsOn) {
      diagnostics.push({ row, field: "endsOn", code: "DATE_ORDER", message: "endsOn must be on or after startsOn" });
    }
  } else {
    required("assessmentId");
    required("studentId");
    required("courseId");
    const score = required("score");
    const maxScore = required("maxScore");
    const submittedAt = required("submittedAt");
    const parsedScore = Number(score);
    const parsedMax = Number(maxScore);
    if (score && (!Number.isFinite(parsedScore) || parsedScore < 0)) {
      diagnostics.push({ row, field: "score", code: "INVALID_SCORE", message: "score must be a non-negative number" });
    }
    if (maxScore && (!Number.isFinite(parsedMax) || parsedMax <= 0)) {
      diagnostics.push({ row, field: "maxScore", code: "INVALID_MAX_SCORE", message: "maxScore must be a positive number" });
    }
    if (score && maxScore && Number.isFinite(parsedScore) && Number.isFinite(parsedMax) && parsedScore > parsedMax) {
      diagnostics.push({ row, field: "score", code: "SCORE_EXCEEDS_MAX", message: "score must not exceed maxScore" });
    }
    if (submittedAt && !isIsoDate(submittedAt)) {
      diagnostics.push({ row, field: "submittedAt", code: "INVALID_DATE", message: "submittedAt must use YYYY-MM-DD" });
    }
  }
  return diagnostics.length === before;
}

export function validateCsv(entityValue: string, csv: string): ValidationResult {
  const entity = (Object.keys(schemas) as Entity[]).includes(entityValue as Entity)
    ? entityValue as Entity
    : null;
  const diagnostics: Diagnostic[] = [];
  const result = (rowsRead: number, acceptedRows: number): ValidationResult => ({
    entity,
    valid: diagnostics.length === 0,
    rowsRead,
    acceptedRows,
    diagnostics,
    limits: { maxBytes: MAX_CSV_BYTES, maxRows: MAX_DATA_ROWS },
  });
  if (!entity) {
    diagnostics.push({ row: 0, code: "UNKNOWN_ENTITY", message: "entity must be students, courses, or assessments" });
    return result(0, 0);
  }
  if (Buffer.byteLength(csv, "utf8") > MAX_CSV_BYTES) {
    diagnostics.push({ row: 0, code: "FILE_TOO_LARGE", message: `CSV exceeds ${MAX_CSV_BYTES} bytes` });
    return result(0, 0);
  }

  const parsed = parseCsv(csv);
  diagnostics.push(...parsed.diagnostics);
  if (parsed.records.length === 0) {
    diagnostics.push({ row: 1, code: "MISSING_HEADER", message: "CSV must include a header row" });
    return result(0, 0);
  }
  const header = parsed.records[0]!.map((value) => value.trim());
  const expected = schemas[entity];
  const positions = new Map<string, number>();
  header.forEach((name, index) => {
    if (!name) diagnostics.push({ row: 1, code: "EMPTY_HEADER", message: `column ${index + 1} has no name` });
    else if (positions.has(name)) diagnostics.push({ row: 1, field: name, code: "DUPLICATE_HEADER", message: `header ${name} occurs more than once` });
    else positions.set(name, index);
  });
  for (const field of expected) {
    if (!positions.has(field)) diagnostics.push({ row: 1, field, code: "MISSING_COLUMN", message: `required column ${field} is missing` });
  }
  for (const field of header) {
    if (field && !expected.includes(field)) diagnostics.push({ row: 1, field, code: "UNKNOWN_COLUMN", message: `column ${field} is not supported for ${entity}` });
  }
  const dataRows = parsed.records.slice(1);
  if (dataRows.length > MAX_DATA_ROWS) {
    diagnostics.push({ row: MAX_DATA_ROWS + 2, code: "ROW_LIMIT", message: `CSV exceeds ${MAX_DATA_ROWS} data rows` });
  }
  let acceptedRows = 0;
  const completeHeader = expected.every((field) => positions.has(field)) &&
    !diagnostics.some((item) => item.row === 1 && ["EMPTY_HEADER", "DUPLICATE_HEADER", "UNKNOWN_COLUMN"].includes(item.code));
  if (completeHeader) {
    dataRows.slice(0, MAX_DATA_ROWS).forEach((cells, index) => {
      const row = index + 2;
      if (cells.every((cell) => cell.trim() === "")) return;
      const before = diagnostics.length;
      if (cells.length !== header.length) {
        diagnostics.push({
          row,
          code: "COLUMN_COUNT",
          message: `row has ${cells.length} cells; expected ${header.length}`,
        });
      }
      const values = new Map<string, string>();
      expected.forEach((field) => values.set(field, cells[positions.get(field)!] ?? ""));
      validateRecord(entity, values, row, diagnostics);
      if (diagnostics.length === before) acceptedRows += 1;
    });
  }
  return result(Math.min(dataRows.length, MAX_DATA_ROWS), acceptedRows);
}
