import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../dist/server.js";
import { MAX_CSV_BYTES, MAX_DATA_ROWS, validateCsv } from "../dist/validator.js";

const studentHeader = "studentId,firstName,lastName,email,cohortId,enrolledAt";

test("validates quoted student rows and reports the accepted count", () => {
  const result = validateCsv(
    "students",
    `${studentHeader}\nS-1,"Ada, Jr",Lovelace,ada@example.org,C-1,2026-09-01\n`,
  );
  assert.equal(result.valid, true);
  assert.equal(result.rowsRead, 1);
  assert.equal(result.acceptedRows, 1);
  assert.deepEqual(result.diagnostics, []);
});

test("returns row-level diagnostics for invalid records and missing columns", () => {
  const result = validateCsv(
    "students",
    "studentId,firstName,lastName,email,cohortId,enrolledAt\nS-1,Ada,Lovelace,not-an-email,C-1,2026-02-30\n",
  );
  assert.equal(result.valid, false);
  assert.equal(result.acceptedRows, 0);
  assert.deepEqual(
    result.diagnostics.filter(({ row }) => row === 2).map(({ field, code }) => [field, code]),
    [["email", "INVALID_EMAIL"], ["enrolledAt", "INVALID_DATE"]],
  );
  assert.ok(validateCsv("courses", "courseId,title\n").diagnostics.some(({ code }) => code === "MISSING_COLUMN"));
});

test("checks assessment score ranges and course date ordering", () => {
  const assessment = validateCsv(
    "assessments",
    "assessmentId,studentId,courseId,score,maxScore,submittedAt\nA-1,S-1,C-1,11,10,2026-10-01\n",
  );
  assert.ok(assessment.diagnostics.some(({ code }) => code === "SCORE_EXCEEDS_MAX"));
  const course = validateCsv(
    "courses",
    "courseId,title,cohortId,startsOn,endsOn\nC-1,Math,C-1,2026-09-02,2026-09-01\n",
  );
  assert.ok(course.diagnostics.some(({ code }) => code === "DATE_ORDER"));
});

test("enforces entity, byte, and row limits", () => {
  assert.equal(validateCsv("learners", studentHeader).diagnostics[0].code, "UNKNOWN_ENTITY");
  assert.equal(validateCsv("students", "x".repeat(MAX_CSV_BYTES + 1)).diagnostics[0].code, "FILE_TOO_LARGE");
  const rows = Array.from({ length: MAX_DATA_ROWS + 1 }, () => "S,A,L,a@example.org,C,2026-01-01").join("\n");
  assert.ok(validateCsv("students", `${studentHeader}\n${rows}`).diagnostics.some(({ code }) => code === "ROW_LIMIT"));
});

test("HTTP API validates imports and rejects malformed payloads", async (t) => {
  const server = createApp();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;

  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  const valid = await fetch(`${base}/validate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ entity: "students", csv: `${studentHeader}\nS-1,Ada,Lovelace,ada@example.org,C-1,2026-09-01` }),
  });
  assert.equal(valid.status, 200);
  assert.equal((await valid.json()).acceptedRows, 1);
  const malformed = await fetch(`${base}/validate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{",
  });
  assert.equal(malformed.status, 400);
});
