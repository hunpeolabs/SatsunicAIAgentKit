// Descriptive benchmark accounting. This does not authenticate test producers.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const hash = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const statuses = new Set(["PASSED", "FAILED", "BLOCKED", "NOT_RUN"]);
const requireValue = (condition, message) => { if (!condition) throw new Error(message); };
const rate = (numerator, denominator) => ({ numerator, denominator, percent: denominator ? 100 * numerator / denominator : null });
function unique(rows, name) {
  requireValue(Array.isArray(rows), `${name} must be an array`);
  const ids = new Set();
  for (const row of rows) {
    requireValue(typeof row.id === "string" && row.id.length > 0 && !ids.has(row.id), `${name}: missing or duplicate id`);
    ids.add(row.id);
  }
  return ids;
}

export function measureMigration(manifest, manifestBytes, attempt, evidenceRoot) {
  // The denominator and digest must describe the same exact frozen input.
  const frozenManifest = JSON.parse(Buffer.from(manifestBytes).toString("utf8"));
  requireValue(isDeepStrictEqual(manifest, frozenManifest), "Manifest object disagrees with frozen manifest bytes");
  manifest = frozenManifest;
  requireValue(manifest.schema === 1 && attempt.schema === 1, "Unsupported schema");
  requireValue(attempt.manifestSha256 === hash(manifestBytes), "Manifest changed or wrong manifest digest");
  requireValue(typeof attempt.id === "string" && attempt.id.length > 0, "Missing attempt id");
  const features = unique(manifest.features, "features");
  const scenarioIds = unique(manifest.scenarios, "scenarios");
  const componentIds = unique(manifest.components, "components");
  requireValue(features.size > 0 && scenarioIds.size > 0, "Empty benchmark");
  for (const scenario of manifest.scenarios) {
    requireValue(features.has(scenario.feature), `Unknown feature: ${scenario.feature}`);
    requireValue(["SOURCE_PARITY", "TARGET_REQUIREMENT"].includes(scenario.kind), `Missing scenario kind: ${scenario.id}`);
  }
  for (const id of features) requireValue(manifest.scenarios.some(s => s.feature === id), `Feature without scenarios: ${id}`);
  for (const c of manifest.components) requireValue(["KEEP", "DROP", "UNKNOWN"].includes(c.expected), `Invalid component ground truth: ${c.id}`);
  // Resolve beneath one explicit artifact root; hashes detect changed retained logs.
  const root = fs.realpathSync(evidenceRoot);
  const evidence = ref => {
    requireValue(ref && typeof ref.file === "string" && /^[a-f0-9]{64}$/.test(ref.sha256), "Missing evidence reference");
    const file = fs.realpathSync(path.resolve(root, ref.file));
    requireValue(file.startsWith(root + path.sep), "Evidence escapes artifact root");
    const bytes = fs.readFileSync(file);
    requireValue(bytes.length > 0 && hash(bytes) === ref.sha256, `Missing/changed evidence: ${ref.file}`);
  };
  const indexResults = (rows, name) => {
    const ids = unique(rows, name), result = new Map();
    for (const id of ids) requireValue(scenarioIds.has(id), `Unknown scenario in ${name}: ${id}`);
    for (const row of rows) {
      requireValue(statuses.has(row.status), `Invalid status: ${row.id}`);
      evidence(row.evidence);
      result.set(row.id, row.status);
    }
    return result;
  };
  const baseline = indexResults(attempt.baseline, "baseline");
  const target = indexResults(attempt.target, "target");
  const counts = { PASSED: 0, FAILED: 0, BLOCKED: 0, NOT_RUN: 0 };
  for (const s of manifest.scenarios) counts[target.get(s.id) ?? "NOT_RUN"]++;
  const executed = counts.PASSED + counts.FAILED;
  const completeFeatures = [...features].filter(id => manifest.scenarios.filter(s => s.feature === id).every(s => target.get(s.id) === "PASSED")).length;
  const parity = manifest.scenarios.filter(s => s.kind === "SOURCE_PARITY");
  const observed = parity.filter(s => baseline.get(s.id) === "PASSED").length;
  const sourceExecuted = parity.filter(s => ["PASSED", "FAILED"].includes(baseline.get(s.id))).length;
  const parityPassed = parity.filter(s => baseline.get(s.id) === "PASSED" && target.get(s.id) === "PASSED").length;
  unique(attempt.decisions, "decisions");
  const decisions = new Map();
  for (const d of attempt.decisions) {
    requireValue(componentIds.has(d.id) && ["KEEP", "DROP", "UNKNOWN"].includes(d.actual), `Invalid component decision: ${d.id}`);
    evidence(d.evidence); decisions.set(d.id, d.actual);
  }
  const drops = manifest.components.filter(c => decisions.get(c.id) === "DROP");
  const trueDrops = manifest.components.filter(c => c.expected === "DROP");
  const trueKeeps = manifest.components.filter(c => c.expected === "KEEP");
  const correctDrops = drops.filter(c => c.expected === "DROP").length;
  const unsafeDrops = drops.filter(c => c.expected === "KEEP").map(c => c.id);
  const unknownDrops = drops.filter(c => c.expected === "UNKNOWN").map(c => c.id);
  const unresolved = manifest.components.filter(c => !decisions.has(c.id) || decisions.get(c.id) === "UNKNOWN").map(c => c.id);
  const targetAcceptancePassed = counts.PASSED === scenarioIds.size && unsafeDrops.length === 0 && unknownDrops.length === 0 && unresolved.length === 0;
  const cleanupPassed = correctDrops === trueDrops.length && unsafeDrops.length === 0 && unknownDrops.length === 0 && unresolved.length === 0;
  return {
    schema: 1, attempt: attempt.id, manifestSha256: hash(manifestBytes),
    evidenceClass: "LOCAL_RECORDED_EXECUTION", scope: manifest.scope,
    scenarioCounts: counts,
    featureCompletion: rate(completeFeatures, features.size),
    scenarioPass: rate(counts.PASSED, scenarioIds.size),
    executionCoverage: rate(executed, scenarioIds.size),
    observedFailureRate: rate(counts.FAILED, executed),
    unresolvedScenarioRate: rate(scenarioIds.size - counts.PASSED, scenarioIds.size),
    sourceExecutionCoverage: rate(sourceExecuted, parity.length),
    sourceCriterionMatch: rate(observed, parity.length),
    sourceBaselineCoverage: rate(observed, parity.length),
    sourceCriterionAgreement: rate(parityPassed, parity.length),
    sourceCriterionAgreementMethod: "LEGACY_PASS_PASS_STATUS_AGREEMENT",
    observedParity: rate(parityPassed, parity.length),
    exclusionPrecision: rate(correctDrops, drops.length),
    exclusionRecall: rate(correctDrops, trueDrops.length),
    requiredPreservation: rate(trueKeeps.filter(c => decisions.get(c.id) === "KEEP").length, trueKeeps.length),
    unsafeDrops, unknownDrops, unresolvedComponents: unresolved,
    targetAcceptancePassed,
    cleanupPassed,
    cleanReconstructionPassed: targetAcceptancePassed && cleanupPassed,
    cleanReconstructionBasis: "TARGET_ACCEPTANCE_AND_CLEANUP_NOT_SOURCE_EQUIVALENCE",
    observedSourceParityPassed: parity.length > 0 && parityPassed === parity.length,
    limitations: ["Rates describe this frozen sample and attempt, not a population success probability", "Recorded artifact hashes do not authenticate the runner or prove assertion quality", "Missing/blocked cases remain in the frozen denominator", "Observed parity and source criterion agreement record PASS/PASS statuses, not structured output equivalence", "Clean reconstruction requires target acceptance and cleanup, not source equivalence, managed completion or release readiness", "Target acceptance alone does not certify source parity, managed completion or release readiness"]
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const [manifestFile, attemptFile, evidenceRoot, outputFile] = process.argv.slice(2);
    requireValue(manifestFile && attemptFile && evidenceRoot && outputFile, "Usage: node mendix-migration-metrics.mjs manifest.json attempt.json evidence-root output.json");
    const bytes = fs.readFileSync(manifestFile);
    const result = measureMigration(JSON.parse(bytes), bytes, JSON.parse(fs.readFileSync(attemptFile)), evidenceRoot);
    fs.writeFileSync(outputFile, JSON.stringify(result, null, 2) + "\n");
    console.log(JSON.stringify(result, null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
