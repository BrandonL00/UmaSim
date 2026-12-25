/**
 * Evaluates browser-local OCR on a private, visually labeled manifest.
 * Start Vite separately. Playwright is intentionally optional: point
 * PLAYWRIGHT_MODULE at an installed playwright/playwright-core package's
 * entry file, and optionally CHROMIUM_PATH at a Chromium executable.
 * Never publish the private manifest or images.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [, , manifestPath, base = "http://127.0.0.1:5173", outputPath] = process.argv;
if (!manifestPath) {
  throw new Error("Usage: node scripts/benchmark-screenshot-recognition.mjs manifest.json [local-Vite-URL] [report.json]");
}
const url = new URL(base);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.protocol !== "http:") {
  throw new Error("Use a local Vite development server to keep screenshot bytes private.");
}
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
if (!Array.isArray(manifest) || !manifest.length) throw new Error("Expected a non-empty array of labeled build cases");
const stats = ["speed", "stamina", "power", "guts", "wit"];
const aptitudes = ["turf", "dirt", "sprint", "mile", "medium", "long", "front", "pace", "late", "end"];
const ids = new Set();
for (const item of manifest) {
  if (!item.id || ids.has(item.id) || !item.images?.length || !item.expected) throw new Error("Each case requires a unique id, images and expected labels");
  const e = item.expected;
  if (!e.character || !e.variant || !/^[1-6]$/.test(String(e.uniqueSkillLevel)) ||
      !stats.every(key => Number.isInteger(Number(e.stats?.[key])) && Number(e.stats[key]) > 0) ||
      !aptitudes.every(key => /^[GFEDCBAS]$/.test(e.aptitudes?.[key])) ||
      !Array.isArray(e.skills) || !e.skills.every(name => typeof name === "string" && name.trim())) {
    throw new Error("Each case requires verified character, canonical variant, all stats, ten grades, owner skill level and visible non-owner skill names");
  }
  ids.add(item.id);
}
const modulePath = process.env.PLAYWRIGHT_MODULE;
const imported = await import(modulePath ? pathToFileURL(path.resolve(modulePath)).href : "playwright");
const chromium = imported.chromium ?? imported.default?.chromium;
if (!chromium) throw new Error("Playwright Chromium is unavailable");
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
const normal = (value) => String(value ?? "").normalize("NFC").replace(/[’‘]/g, "'").replace(/◯/g, "○").trim().replace(/\s+/g, " ").toLowerCase();
const scoreField = (actual, expected) => actual === "" || actual == null ? "abstained" : normal(actual) === normal(expected) ? "correct" : "wrong";
const counts = () => ({ correct: 0, abstained: 0, wrong: 0 });
const mime = (name) => ({ ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" })[path.extname(name).toLowerCase()];
const aggregate = { builds: manifest.length, failed: 0, stats: counts(), aptitudes: counts(), card: counts(), uniqueLevel: counts(), skills: counts(), milliseconds: 0 };
const cases = [];
try {
  for (const item of manifest) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    await context.route("**/*", (route) => {
      const target = new URL(route.request().url());
      return target.origin === url.origin || ["blob:", "data:"].includes(target.protocol) ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    const started = performance.now();
    try {
      await page.goto(url.href);
      const files = await Promise.all(item.images.map(async (relative) => {
        const filename = path.resolve(path.dirname(manifestPath), relative);
        const type = mime(filename);
        if (!type) throw new Error("Only PNG, JPEG and WebP supported");
        return { name: path.basename(filename), type, data: (await readFile(filename)).toString("base64") };
      }));
      const actual = await page.evaluate(async (files) => {
        const { recognizeScreenshots } = await import("/src/features/race-sim/import/screenshotOcr.ts");
        const blobs = files.map(f => new File([Uint8Array.from(atob(f.data), c => c.charCodeAt(0))], f.name, { type: f.type }));
        const job = new AbortController();
        const timer = setTimeout(() => job.abort(), 90_000 * blobs.length);
        try {
          const r = await recognizeScreenshots(blobs, job.signal, () => {});
          return { draft: r.draft, coverageComplete: r.coverageComplete };
        } finally {
          clearTimeout(timer);
        }
      }, files);
      const expected = item.expected, d = actual.draft;
      const result = { id: item.id, stats: counts(), aptitudes: counts(), card: counts(), uniqueLevel: counts(), skills: counts(), coverage: actual.coverageComplete ?? null, milliseconds: Math.round(performance.now()-started) };
      for (const k of stats) result.stats[scoreField(d.stats[k], expected.stats[k])]++;
      for (const k of aptitudes) result.aptitudes[scoreField(d.aptitudes[k], expected.aptitudes[k])]++;
      result.card[!d.character || !d.variant ? "abstained" : normal(d.character) === normal(expected.character) && normal(d.variant) === normal(expected.variant) ? "correct" : "wrong"]++;
      result.uniqueLevel[scoreField(d.uniqueSkillLevel, expected.uniqueSkillLevel)]++;
      const want = new Set(expected.skills.map(normal));
      const got = new Set(d.skills.split(/\r?\n/).map(normal).filter(Boolean));
      for (const name of want) result.skills[got.has(name) ? "correct" : "abstained"]++;
      for (const name of got) if (!want.has(name)) result.skills.wrong++;
      for (const field of ["stats", "aptitudes", "card", "uniqueLevel", "skills"]) {
        for (const metric of Object.keys(result[field])) aggregate[field][metric] += result[field][metric];
      }
      aggregate.milliseconds += result.milliseconds;
      cases.push(result);
      console.log(JSON.stringify(result));
    } catch (error) {
      aggregate.failed++;
      const expected = item.expected;
      aggregate.stats.abstained += stats.length;
      aggregate.aptitudes.abstained += aptitudes.length;
      aggregate.card.abstained++;
      aggregate.uniqueLevel.abstained++;
      aggregate.skills.abstained += expected.skills.length;
      cases.push({ id: item.id, failed: true, error: error instanceof Error ? error.message : String(error) });
      console.error(JSON.stringify(cases.at(-1)));
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
console.log(JSON.stringify({ aggregate }));
if (outputPath) await writeFile(outputPath, JSON.stringify({ aggregate, cases }, null, 2) + "\n");
if (aggregate.failed) process.exitCode = 1;
