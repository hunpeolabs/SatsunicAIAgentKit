// Qualification of an agent-built target. This runner does not generate the app.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { loadTask, sourceRevision, targetRevision } from "../../src/mendix-migrate/state.mjs";
const argv = process.argv.slice(2);
const option = key => { const i = argv.indexOf(key); if (i < 0 || !argv[i + 1]) throw new Error(`Missing ${key}`); return path.resolve(argv[i + 1]); };
const source = option("--source"), target = option("--target"), output = option("--output"), cli = option("--cli"), baseline = option("--baseline");
fs.mkdirSync(output, { recursive: true });
const { state } = loadTask(target);
const report = { schema: 1, status: "FAILED", evidenceClass: "LOCAL_EXECUTION", generation: "Agent-built source-derived target; runner only qualifies existing files", source: state.source, stack: state.stack, node: process.version, platform: process.platform, steps: [], limitations: ["Source Security Off and incomplete UI: no observed original UI/security parity", "One Orders fixture does not qualify arbitrary Mendix constructs or stack combinations", "No production data export/cutover or production identity qualification", "Local execution is not independent signed release review"] };
const run = (name, command, args, expected = 0) => {
  const result = spawnSync(command, args, { cwd: target, env: process.env, encoding: "utf8", timeout: 600000, maxBuffer: 8 * 1024 * 1024 });
  fs.writeFileSync(path.join(output, `${name}.log`), `${result.stdout ?? ""}\n${result.stderr ?? ""}`);
  assert.equal(result.error, undefined, `${name}: ${result.error}`); assert.equal(result.signal, null, `${name} interrupted`); assert.equal(result.status, expected, `${name}: exit ${result.status}`);
  report.steps.push({ name, exit: result.status }); return result.stdout;
};
const put = (name, value) => { const file = path.join(output, name); fs.writeFileSync(file, JSON.stringify(value, null, 2)); return file; };
try {
  assert.equal(fs.realpathSync(source), state.source.root);
  assert.equal(sourceRevision(state), state.source.revision);
  const xml = fs.readFileSync(baseline, "utf8");
  assert.match(xml, /tests="10"/); assert.match(xml, /failures="0"/); assert.match(xml, /errors="0"/); assert.match(xml, /skipped="0"/);
  report.baseline = { sha256: crypto.createHash("sha256").update(xml).digest("hex"), tests: 10, status: "PASSED", scope: "Mendix11.13 runtime source copy" };
  // Named baseline instances are disposable; target requests run after baseline exit.
  const containers = run("baseline-stopped", "docker", ["ps", "--format", "{{.Names}}"]);
  assert.equal(containers.split("\n").some(name => name.startsWith("aak-mendix-migrate-baseline-")), false);
  for (const feature of state.features) {
    const input = put(`checkpoint-${feature.id}.json`, { feature: feature.id, status: "IMPLEMENTED", files: ["backend/main.go", "backend/schema.sql", "frontend/app/page.js"], next: "Run all source-derived acceptance checks" });
    run(`checkpoint-${feature.id}`, process.execPath, [cli, "migrate", "checkpoint", "--target", target, "--file", input]);
  }
  const original = fs.readFileSync(path.join(target, "backend/main.go"), "utf8");
  for (const [name, before, after] of [["wrong-total", "o.Total = int64(o.Quantity) * o.Price", "o.Total = int64(o.Quantity) + o.Price"], ["cross-tenant", 'return u.Tenant == o.Tenant && (u.Name == o.Owner || u.Role == "manager")', "return true"]]) {
    assert.equal(original.includes(before), true, `Mutation anchor ${name} missing`);
    try {
      fs.writeFileSync(path.join(target, "backend/main.go"), original.replace(before, after));
      run(`mutant-${name}`, process.execPath, ["tests/check.mjs", "behavior", `coverage/mendix-migrate/mutant-${name}-${crypto.randomUUID()}.json`], 1);
    } finally { fs.writeFileSync(path.join(target, "backend/main.go"), original); }
  }
  const attempt = crypto.randomUUID();
  const checks = ["build", "behavior", "authorization", "browser", "database", "independence"].map(category => {
    const resultFile = `coverage/mendix-migrate/${category}-${attempt}.json`;
    return { id: category, category, command: [process.execPath, "tests/check.mjs", category, resultFile], features: state.features.map(f => f.id), resultFile, timeoutMs: 600000 };
  });
  const plan = put("verification-plan.json", { checks });
  const result = JSON.parse(run("verification", process.execPath, [cli, "migrate", "verify", "--target", target, "--file", plan]));
  assert.equal(result.status, "PASSED"); report.verification = result.verification;
  run("completion-gate", process.execPath, [cli, "migrate", "gate", "--target", target]);
  try {
    fs.appendFileSync(path.join(target, "backend/main.go"), "\n// stale candidate probe\n");
    run("stale-blocked", process.execPath, [cli, "migrate", "gate", "--target", target], 1);
  } finally { fs.writeFileSync(path.join(target, "backend/main.go"), original); }
  run("restored-gate", process.execPath, [cli, "migrate", "gate", "--target", target]);
  assert.equal(sourceRevision(state), state.source.revision);
  report.targetRevision = targetRevision(target); report.sourceUnchanged = true; report.status = "PASSED";
} catch (error) { report.error = error.stack; process.exitCode = 1; }
put("report.json", report); console.log(JSON.stringify(report, null, 2));
