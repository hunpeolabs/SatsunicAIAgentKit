import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { measureMigration } from "../scripts/reference/mendix-migration-metrics.mjs";

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "migration-metrics-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const log = "retained runner output\n";
  fs.writeFileSync(path.join(root, "run.log"), log);
  const ref = { file: "run.log", sha256: crypto.createHash("sha256").update(log).digest("hex") };
  const manifest = { schema: 1, scope: "Metric arithmetic fixture, not migration proof", features: [{ id: "member" }, { id: "job" }], scenarios: [
    { id: "save", feature: "member", kind: "SOURCE_PARITY" },
    { id: "bad-input", feature: "member", kind: "SOURCE_PARITY" },
    { id: "restart", feature: "job", kind: "TARGET_REQUIREMENT" }
  ], components: [{ id: "event-only", expected: "KEEP" }, { id: "sample", expected: "DROP" }, { id: "plugin", expected: "UNKNOWN" }] };
  const bytes = Buffer.from(JSON.stringify(manifest));
  const attempt = { schema: 1, id: "a1", manifestSha256: crypto.createHash("sha256").update(bytes).digest("hex"), baseline: [{ id: "save", status: "PASSED", evidence: ref }], target: [{ id: "save", status: "PASSED", evidence: ref }, { id: "bad-input", status: "FAILED", evidence: ref }], decisions: [{ id: "event-only", actual: "KEEP", evidence: ref }, { id: "sample", actual: "DROP", evidence: ref }, { id: "plugin", actual: "UNKNOWN", evidence: ref }] };
  return { root, ref, manifest, bytes, attempt, measure() { return measureMigration(this.manifest, this.bytes, this.attempt, this.root); } };
}

test("missing cases stay in denominators; partial features and unobserved source cannot pass", t => {
  const f = fixture(t), r = f.measure();
  assert.deepEqual(r.scenarioCounts, { PASSED: 1, FAILED: 1, BLOCKED: 0, NOT_RUN: 1 });
  assert.equal(r.observedFailureRate.percent, 50);
  assert.equal(r.scenarioPass.denominator, 3);
  assert.equal(r.featureCompletion.numerator, 0);
  assert.equal(r.sourceBaselineCoverage.percent, 50);
  assert.equal(r.targetAcceptancePassed, false);
  assert.equal(r.observedSourceParityPassed, false);
});
test("the reported digest cannot bind an altered in-memory denominator or cleanup ground truth", t => {
  const f = fixture(t);
  f.manifest.features = [f.manifest.features[0]];
  f.manifest.scenarios = f.manifest.scenarios.slice(0, 2);
  f.bytes = Buffer.from(JSON.stringify(f.manifest));
  f.attempt.manifestSha256 = crypto.createHash("sha256").update(f.bytes).digest("hex");
  f.attempt.target = [f.attempt.target[0]];
  f.attempt.decisions[2].actual = "KEEP";
  assert.equal(f.measure().scenarioPass.percent, 50);
  const frozen = JSON.parse(f.bytes);
  f.manifest.scenarios.pop();
  assert.throws(() => f.measure(), /disagrees with frozen manifest bytes/);
  f.manifest = structuredClone(frozen);
  f.manifest.components[0].expected = "DROP";
  assert.throws(() => f.measure(), /disagrees with frozen manifest bytes/);
  f.manifest = { components: frozen.components, scenarios: frozen.scenarios, features: frozen.features, scope: frozen.scope, schema: frozen.schema };
  const restored = f.measure();
  assert.equal(restored.scenarioPass.denominator, 2);
  assert.equal(restored.targetAcceptancePassed, false);
  assert.equal(restored.manifestSha256, f.attempt.manifestSha256);
});
test("a source criterion failure is executed evidence but is not criterion agreement", t => {
  const f = fixture(t);
  f.attempt.baseline.push({ id: "bad-input", status: "FAILED", evidence: f.ref });
  const r = f.measure();
  assert.equal(r.sourceExecutionCoverage.percent, 100);
  assert.equal(r.sourceCriterionMatch.percent, 50);
  assert.deepEqual(r.sourceBaselineCoverage, r.sourceCriterionMatch);
  assert.deepEqual(r.observedParity, r.sourceCriterionAgreement);
  assert.equal(r.sourceCriterionAgreement.percent, 50);
  assert.equal(r.sourceCriterionAgreementMethod, "LEGACY_PASS_PASS_STATUS_AGREEMENT");
  assert.equal(r.observedSourceParityPassed, false);
  f.attempt.baseline[1].status = "BLOCKED";
  assert.equal(f.measure().sourceExecutionCoverage.percent, 50);
  f.attempt.baseline[1].status = "NOT_RUN";
  assert.equal(f.measure().sourceExecutionCoverage.percent, 50);
});
test("blocked cases do not lower observed failure rate or disappear from coverage", t => {
  const f = fixture(t); f.attempt.target[1].status = "BLOCKED";
  const r = f.measure(); assert.equal(r.executionCoverage.numerator, 1);
  assert.equal(r.unresolvedScenarioRate.numerator, 2); assert.equal(r.observedFailureRate.denominator, 1);
});
test("zero executed tests has unknown failure rate, not zero", t => {
  const f = fixture(t); f.attempt.target = [];
  assert.equal(f.measure().observedFailureRate.percent, null);
});
test("unsafe removal and uncertain removal prevent acceptance despite passing tests", t => {
  const f = fixture(t); f.attempt.target = f.manifest.scenarios.map(s => ({ id: s.id, status: "PASSED", evidence: f.ref }));
  f.attempt.decisions.forEach(d => d.actual = "DROP");
  const r = f.measure(); assert.equal(r.featureCompletion.percent, 100);
  assert.equal(r.exclusionPrecision.denominator, 3); assert.equal(r.exclusionPrecision.numerator, 1);
  assert.deepEqual(r.unsafeDrops, ["event-only"]); assert.deepEqual(r.unknownDrops, ["plugin"]);
  assert.equal(r.requiredPreservation.percent, 0); assert.equal(r.targetAcceptancePassed, false);
  assert.equal(r.cleanupPassed, false); assert.equal(r.cleanReconstructionPassed, false);
});
test("retaining known junk preserves legacy target acceptance but does not pass cleanup", t => {
  const f = fixture(t);
  f.attempt.target = f.manifest.scenarios.map(s => ({ id: s.id, status: "PASSED", evidence: f.ref }));
  f.attempt.decisions[1].actual = "KEEP";
  f.attempt.decisions[2].actual = "KEEP";
  let r = f.measure();
  assert.equal(r.targetAcceptancePassed, true);
  assert.equal(r.exclusionRecall.percent, 0);
  assert.equal(r.cleanupPassed, false);
  assert.equal(r.cleanReconstructionPassed, false);
  f.attempt.decisions[1].actual = "DROP";
  r = f.measure();
  assert.equal(r.cleanupPassed, true);
  assert.equal(r.cleanReconstructionPassed, true);
  assert.equal(r.observedSourceParityPassed, false);
  assert.equal(r.cleanReconstructionBasis, "TARGET_ACCEPTANCE_AND_CLEANUP_NOT_SOURCE_EQUIVALENCE");
  f.attempt.target[0].status = "FAILED";
  r = f.measure();
  assert.equal(r.cleanupPassed, true);
  assert.equal(r.targetAcceptancePassed, false);
  assert.equal(r.cleanReconstructionPassed, false);
});
test("duplicate, unknown, changed, or escaped evidence cannot produce rates", t => {
  const f = fixture(t);
  f.attempt.target.push(f.attempt.target[0]); assert.throws(() => f.measure(), /duplicate/); f.attempt.target.pop();
  f.attempt.target[0].id = "invented"; assert.throws(() => f.measure(), /Unknown scenario/); f.attempt.target[0].id = "save";
  f.attempt.manifestSha256 = "0".repeat(64); assert.throws(() => f.measure(), /digest/);
  f.attempt.manifestSha256 = crypto.createHash("sha256").update(f.bytes).digest("hex");
  fs.writeFileSync(path.join(f.root, "run.log"), "tampered"); assert.throws(() => f.measure(), /changed evidence/);
});
test("target acceptance and observed parity remain separate claims", t => {
  const f = fixture(t); f.attempt.target = f.manifest.scenarios.map(s => ({ id: s.id, status: "PASSED", evidence: f.ref }));
  f.attempt.decisions[2].actual = "KEEP";
  assert.equal(f.measure().targetAcceptancePassed, true); assert.equal(f.measure().observedSourceParityPassed, false);
  f.attempt.baseline.push({ id: "bad-input", status: "PASSED", evidence: f.ref });
  assert.equal(f.measure().observedSourceParityPassed, true);
});
test("symlinked external logs cannot serve as retained benchmark evidence", t => {
  const f = fixture(t);
  const external = fs.mkdtempSync(path.join(os.tmpdir(), "migration-external-"));
  t.after(() => fs.rmSync(external, { recursive: true, force: true }));
  const file = path.join(external, "outside.log"); fs.writeFileSync(file, "external");
  fs.symlinkSync(file, path.join(f.root, "link.log"));
  f.attempt.target[0].evidence = { file: "link.log", sha256: crypto.createHash("sha256").update("external").digest("hex") };
  assert.throws(() => f.measure(), /escapes artifact root/);
});
