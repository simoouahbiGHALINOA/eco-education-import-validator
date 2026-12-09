import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { validateCsv, MAX_CSV_BYTES } from "./validator.js";

const MAX_REQUEST_BYTES = MAX_CSV_BYTES + 16_384;

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(body));
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > MAX_REQUEST_BYTES) {
      throw Object.assign(new Error("request body exceeds the allowed size"), { status: 413 });
    }
    chunks.push(buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw Object.assign(new Error("request body must be valid JSON"), { status: 400 });
  }
}

export function createApp() {
  return createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (request.method === "GET" && url.pathname === "/health") {
      send(response, 200, { status: "ok", service: "eco-education-import-validator" });
      return;
    }
    if (request.method === "GET" && url.pathname === "/") {
      send(response, 200, {
        service: "eco-education-import-validator",
        endpoint: "POST /validate",
        supportedRecords: ["students", "courses", "assessments"],
      });
      return;
    }
    if (request.method !== "POST" || url.pathname !== "/validate") {
      send(response, 404, { error: "not found" });
      return;
    }
    try {
      const payload = await readJson(request);
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        send(response, 400, { error: "request must be an object with entity and csv fields" });
        return;
      }
      const input = payload as Record<string, unknown>;
      if (typeof input.entity !== "string" || typeof input.csv !== "string") {
        send(response, 400, { error: "entity and csv must both be strings" });
        return;
      }
      const result = validateCsv(input.entity, input.csv);
      send(response, 200, result);
    } catch (error) {
      const status = typeof error === "object" && error !== null && "status" in error
        ? Number((error as { status: unknown }).status)
        : 400;
      send(response, status, { error: error instanceof Error ? error.message : "invalid request" });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT ?? 4173);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("PORT must be an integer from 1 through 65535");
  }
  createApp().listen(port, "127.0.0.1", () => {
    console.log(`eco-education-import-validator listening on http://127.0.0.1:${port}`);
  });
}
