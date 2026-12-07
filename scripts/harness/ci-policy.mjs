import { deliveryDigest, readDeliveryJson } from "../../src/delivery-evidence.mjs";
import { detectNpmPipeline } from "../../src/pipeline-policy.mjs";
// Root application metadata adds scope without changing canonical execution.
function canonicalExecution(check) {
  if (!check) return check;
  const value = { ...check };
  if (value.application === ".") delete value.application;
  if (value.cwd === ".") delete value.cwd;
  return value;
}
export function assertCanonicalCiPolicy(root) {
  const configured = readDeliveryJson(root, ".ai/verification.json"), canonical = detectNpmPipeline(root).checks;
  // Keep package.json's baseline commands unchanged while requiring the v2
  // obligations as separate candidate-bound checks in every CI handoff.
  const manifest = readDeliveryJson(root, "package.json"), scripts = manifest.scripts ?? {};
  const partitionedTests = manifest.name === "@hunpeolabs/ai-agent-kit";
  if (partitionedTests) {
    const index = canonical.findIndex(check => check.id === "test");
    const test = canonical[index];
    if (scripts.test !== "node --test" || !test || test.command !== "npm" || JSON.stringify(test.args) !== JSON.stringify(["run", "test"])) throw new Error("Canonical kit CI requires the unchanged complete npm test command.");
    // One healthy full run now exceeds the ordinary 600s command budget on
    // supported runtimes. Execute all four built-in file partitions sequentially,
    // each with its own candidate-bound receipt and the original check limits.
    // Pin file concurrency instead of inheriting the runner's CPU-dependent default.
    canonical.splice(index, 1, ...[1, 2, 3, 4].map(part => ({ ...test, id: `test-shard-${part}`, args: ["run", "test", "--", "--test-concurrency=2", `--test-shard=${part}/4`] })));
  }
  for (const name of ["harness:inventory", "eval:developer", "quality:node"]) {
    if (typeof scripts[name] !== "string" || !scripts[name].trim()) throw new Error(`Missing canonical CI extension script: ${name}`);
    const check = { id: name.replaceAll(":", "-"), tier: "handoff", kind: "test", required: true, commit: false, parser: "exit", command: "npm", args: ["run", name], timeout_ms: 600000, tool_version: "npm; package-lock.json pins dependencies" };
    if (!canonical.some(item => item.id === check.id)) canonical.push(check);
  }
  if (configured.review_required !== true || !Array.isArray(configured.checks)
    || new Set(configured.checks.map(check => check.id)).size !== configured.checks.length
    || partitionedTests && configured.checks.some(check => (check.id === "test" || check.id.startsWith("test-shard-")) && !["test-shard-1", "test-shard-2", "test-shard-3", "test-shard-4"].includes(check.id))
    || canonical.some(check => deliveryDigest(canonicalExecution(configured.checks.find(item => item.id === check.id) ?? null)) !== deliveryDigest(check))
    || configured.checks.filter(check => !canonical.some(item => item.id === check.id)).some(check => check.tier !== "release" || check.required !== true || check.triggers)) throw new Error("CI policy must retain every canonical package verification stage and threshold, independent review, and unconditional required release extensions.");
  return configured;
}
