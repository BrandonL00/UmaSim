import { appendFile, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const debugLogPath = path.resolve("race-logs/debug/race-debug.ndjson");
const maxDebugLogRequestBytes = 5 * 1024 * 1024;
const debugLogIndexLimit = 60;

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

        let body = "";
        let receivedBytes = 0;
        request.setEncoding("utf8");
        request.on("data", (chunk: string) => {
          receivedBytes += Buffer.byteLength(chunk);
          if (receivedBytes <= maxDebugLogRequestBytes) body += chunk;
        });
        request.on("end", () => {
          if (receivedBytes > maxDebugLogRequestBytes) {
            response.statusCode = 413;
            response.end("Debug log entry is too large.");
            return;
          }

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
        });
      });
    },
  };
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

export default defineConfig({
  base: "./",
  plugins: [react(), localRaceDebugLogPlugin()],
});
