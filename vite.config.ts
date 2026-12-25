import { appendFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const debugLogPath = path.resolve("race-logs/debug/race-debug.ndjson");
const maxDebugLogRequestBytes = 5 * 1024 * 1024;
const debugLogIndexLimit = 60;
const localUmaLibraryPath = path.resolve("race-logs/uma-library.json");
const maxUmaLibraryRequestBytes = 5 * 1024 * 1024;

type DebugLogEntry = {
  id: string;
  event: "batch-start" | "replay-start";
  loggedAt: string;
  sessionId: string;
  runCount: number | null;
  setup: unknown;
};

let debugLogIndexCache: { modifiedMs: number; size: number; entries: DebugLogEntry[] } | null = null;

function localRaceDebugLogPlugin(): Plugin {
  return {
    name: "umasim-local-race-debug-log",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__umasim-uma-library", (request, response, next) => {
        if (request.method === "GET") {
          void readFile(localUmaLibraryPath, "utf8")
            .catch((error: NodeJS.ErrnoException) => {
              if (error.code === "ENOENT") {
                response.statusCode = 404;
                response.end("Local Uma library does not exist yet.");
                return null;
              }
              return Promise.reject(error);
            })
            .then((document) => {
              if (document === null) return;
              response.setHeader("content-type", "application/json");
              response.end(document);
            })
            .catch(() => {
              response.statusCode = 500;
              response.end("Unable to read local Uma library.");
            });
          return;
        }

        if (request.method !== "PUT") {
          next();
          return;
        }

        readRequestBody(request, maxUmaLibraryRequestBytes)
          .then((body) => {
            JSON.parse(body);
            return mkdir(path.dirname(localUmaLibraryPath), { recursive: true })
              .then(() => writeFile(localUmaLibraryPath, body, "utf8"));
          })
          .then(() => response.end())
          .catch((error) => {
            response.statusCode = error instanceof SyntaxError ? 400 : 500;
            response.end(error instanceof SyntaxError ? "Uma library must be valid JSON." : "Unable to write local Uma library.");
          });
      });

      server.middlewares.use("/__umasim-debug-log/entries", (request, response, next) => {
        if (request.method !== "GET") {
          next();
          return;
        }

        void readDebugLogIndex()
          .then((entries) => {
            response.setHeader("content-type", "application/json");
            response.end(JSON.stringify({ entries }));
          })
          .catch(() => {
            response.statusCode = 500;
            response.end("Unable to read debug log.");
          });
      });

      server.middlewares.use("/__umasim-debug-log", (request, response, next) => {
        if (request.method !== "POST") {
          next();
          return;
        }

        readRequestBody(request, maxDebugLogRequestBytes).then((body) => {
          try {
            JSON.parse(body);
          } catch {
            response.statusCode = 400;
            response.end("Debug log entry must be JSON.");
            return;
          }

          void mkdir(path.dirname(debugLogPath), { recursive: true })
            .then(() => appendFile(debugLogPath, `${body}\n`, "utf8"))
            .then(() => response.end())
            .catch(() => {
              response.statusCode = 500;
              response.end("Unable to write debug log.");
            });
        }).catch(() => {
          response.statusCode = 413;
          response.end("Debug log entry is too large.");
        });
      });
    },
  };
}

function readRequestBody(request: NodeJS.ReadableStream, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";
    let receivedBytes = 0;
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      receivedBytes += Buffer.byteLength(chunk);
      if (receivedBytes > maxBytes) {
        reject(new Error("Request body is too large."));
        return;
      }
      body += chunk;
    });
    request.on("end", () => resolve(body));
    request.on("error", reject);
  });
}

async function readDebugLogIndex(): Promise<DebugLogEntry[]> {
  let fileInfo;
  try {
    fileInfo = await stat(debugLogPath);
  } catch {
    return [];
  }

  if (debugLogIndexCache?.modifiedMs === fileInfo.mtimeMs && debugLogIndexCache.size === fileInfo.size) {
    return debugLogIndexCache.entries;
  }

  const entries: DebugLogEntry[] = [];
  const input = createInterface({ input: createReadStream(debugLogPath, { encoding: "utf8" }), crlfDelay: Infinity });

  for await (const line of input) {
    const entry = parseDebugLogEntry(line);
    if (entry) entries.push(entry);
  }

  const recentEntries = entries.slice(-debugLogIndexLimit).reverse();
  debugLogIndexCache = { modifiedMs: fileInfo.mtimeMs, size: fileInfo.size, entries: recentEntries };
  return recentEntries;
}

function parseDebugLogEntry(line: string): DebugLogEntry | null {
  try {
    const value = JSON.parse(line) as {
      event?: string;
      loggedAt?: string;
      sessionId?: string;
      payload?: { setup?: unknown; runCount?: unknown };
    };
    if (
      (value.event !== "batch-start" && value.event !== "replay-start")
      || typeof value.loggedAt !== "string"
      || typeof value.sessionId !== "string"
      || !value.payload?.setup
    ) {
      return null;
    }

    return {
      id: `${value.sessionId}:${value.event}:${value.loggedAt}`,
      event: value.event,
      loggedAt: value.loggedAt,
      sessionId: value.sessionId,
      runCount: typeof value.payload.runCount === "number" ? value.payload.runCount : null,
      setup: value.payload.setup,
    };
  } catch {
    return null;
  }
}

/** Emit only the English LSTM model; load it on demand, same-origin. */
function screenshotOcrModelPlugin(): Plugin {
  const require = createRequire(import.meta.url);
  const modelPath = require.resolve("@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz");
  const modelName = "ocr/eng.traineddata.gz";
  return {
    name: "umasim-screenshot-ocr-model",
    configureServer(server) {
      server.middlewares.use("/" + modelName, (_request, response) => {
        response.setHeader("Content-Type", "application/octet-stream");
        createReadStream(modelPath).pipe(response);
      });
    },
    async generateBundle() {
      this.emitFile({ type: "asset", fileName: modelName, source: await readFile(modelPath) });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), localRaceDebugLogPlugin(), screenshotOcrModelPlugin()],
});
