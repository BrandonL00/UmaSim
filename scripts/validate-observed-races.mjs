// Compare game-recorded outcomes to independent v4 seed draws. Never generate ground truth.
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createServer } from "vite";

const args = process.argv.slice(2);
const path = args.find(arg => !arg.startsWith("--"));
function flag(name, fallback) {
  return args.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
}
if (!path || args.includes("--help")) {
  console.log("Usage: npm run validate:observed -- CORPUS.json [--samples=100] [--seed=baseline] [--split=holdout|calibration] [--out=REPORT.json]");
  process.exit(path ? 0 : 1);
}
const samples = Number(flag("samples", "100"));
const seedNamespace = flag("seed", "baseline");
const split = flag("split", "holdout");
if (!["holdout", "calibration"].includes(split) || !Number.isInteger(samples) || samples < 1 || samples > 1000)
  throw new Error("Choose --split=holdout or calibration, and 1–1000 samples per observed field.");

const bytes = await readFile(path);
const server = await createServer({ configFile: false, logLevel: "error", server: { middlewareMode: true }, appType: "custom" });
try {
  const { catalog } = await server.ssrLoadModule("/src/data/catalog.ts");
  const { getRaceEngine } = await server.ssrLoadModule("/src/domain/race/engineRegistry.ts");
  const { parseObservedRaceCorpus, compareObservedFixture, summarizeObservedComparisons } = await server.ssrLoadModule("/src/validation/observedRaces.ts");
  const corpus = parseObservedRaceCorpus(JSON.parse(bytes.toString("utf8")), catalog);
  const engine = getRaceEngine("v4");
  const comparisons = [];
  for (const fixture of corpus.fixtures.filter(f => f.split === split)) {
    comparisons.push(compareObservedFixture(fixture, catalog, samples, seedNamespace, engine));
    console.error(`Compared ${fixture.id}: ${fixture.observations.length} observed vs ${samples} simulations`);
  }
  const report = {
    schemaVersion: 1, kind: "observed-comparison", engine: engine.id, simulationTickSeconds: engine.simulationTickSeconds,
    corpusSHA256: createHash("sha256").update(bytes).digest("hex"),
    split, seedNamespace, simulationSamplesPerField: samples,
    caveat: "Conditional stochastic comparison against contributor-supplied evidence, not same-seed equivalence, a representative sample, or a certification of the evidence. Unknown historical client versions may differ from current skill definitions.",
    summary: summarizeObservedComparisons(comparisons), comparisons,
  };
  console.log(JSON.stringify(report.summary, null, 2));
  const output = flag("out", "");
  if (output) await writeFile(output, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  else console.log(JSON.stringify(report));
} finally {
  await server.close();
}
