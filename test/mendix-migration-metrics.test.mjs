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
