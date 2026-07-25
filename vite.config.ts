import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const debugLogPath = path.resolve("race-logs/debug/race-debug.ndjson");
const maxDebugLogRequestBytes = 5 * 1024 * 1024;

function localRaceDebugLogPlugin(): Plugin {
  return {
    name: "umasim-local-race-debug-log",
    apply: "serve",
    configureServer(server) {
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

export default defineConfig({
  base: "./",
  plugins: [react(), localRaceDebugLogPlugin()],
});
