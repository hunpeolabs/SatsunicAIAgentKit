import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startMigration, linkMigration, inspectMigration, inspectAnalysis, recordMigration, verifyMigration, refreshMigration, isMigrationRequest, REQUIRED_CHECKS } from "../src/mendix-migrate/workflow.mjs";
import { migrationStatus, migrationAdmission, migrationInput, writeJson, loadTask, sourceRevision, withLock } from "../src/mendix-migrate/state.mjs";
import { parseBootstrapArgs, parseUpdateArgs } from "../src/cli.mjs";
import { inferTaskIntent, routeTask } from "../src/workflow-routing.mjs";
import { setupMendix } from "../src/mendix/setup.mjs";
import { setupMigration } from "../src/mendix-migrate/setup.mjs";
import { hash, readState } from "../src/mendix/project.mjs";
import { execFileSync } from "node:child_process";
import { createTask } from "../src/governed-runtime.mjs";
import { installVerificationPolicy, verificationDecision } from "../src/verification.mjs";
import { deliveryInput } from "../src/delivery-evidence.mjs";
import { graph } from "./fixtures/mendix-migrate/analysis.mjs";

const stack = { frontend: "Next.js", backend: "Go", database: "PostgreSQL" };
function fixture(t) {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "aak-migrate-"));
  t.after(() => fs.rmSync(base, { force: true, recursive: true }));
  const source = path.join(base, "source"), target = path.join(base, "target"); fs.mkdirSync(source); fs.mkdirSync(target);
  fs.writeFileSync(path.join(source, "App.mpr"), "component fixture model, not a real Mendix app");
  writeJson(source, ".ai-agent-kit/mendix/installation.json", { schema: 1, project: "App.mpr", readReady: true, identity: { version: "11.13.0" } });
  writeJson(source, ".ai-agent-kit/mendix-migrate/installation.json", { schema: 1, enabled: true });
  return { source, target };
}
function start(f) { return startMigration({ ...f, stack, request: "Rebuild this Mendix application with the chosen stack" }); }
async function prepared(t) {
  const f = fixture(t); start(f);
  const read = await inspectMigration(f.target, {}, { call: async () => ({ revision: sourceRevision(loadTask(f.target).state), mdl: "Module.Orders" }) });
  await recordMigration(f.target, "analyze", graph(sourceRevision(loadTask(f.target).state), read.evidenceRef));
  await recordMigration(f.target, "specification", { features: [{ id: "orders", summary: "Create orders", acceptance: ["Reject invalid quantities"], sources: [read.evidenceRef] }], gaps: [], excluded: [] });
  await recordMigration(f.target, "design", { architecture: "Orders module", api: "POST /orders", data: "PostgreSQL constraints", authorization: "Owner access", operations: "Retry transaction", decisions: ["Keep explicit SQL"] });
  fs.writeFileSync(path.join(f.target, "app.mjs"), "export const total = (q,p) => q*p;\n");
  fs.writeFileSync(path.join(f.target, "check.mjs"), `import fs from 'node:fs';import assert from 'node:assert/strict';import {total} from './app.mjs';assert.equal(total(3,10),30);assert.equal(total(0,10),0);assert.equal(total(2,10),20);assert.equal(total(1,10),10);fs.mkdirSync('coverage/mendix-migrate',{recursive:true});fs.writeFileSync(process.argv[2],JSON.stringify({schema:1,assertions:4,failures:0,skipped:0,obligations:[{id:'create-order',case:'positive',status:'PASSED'},{id:'create-order',case:'negative',status:'PASSED'},{id:'save-order',case:'success',status:'PASSED'},{id:'save-order',case:'rollback',status:'PASSED'}]}));\n`);
  await recordMigration(f.target, "checkpoint", { feature: "orders", status: "IMPLEMENTED", files: ["app.mjs"], next: "Run all required checks" });
  return f;
}
function checks(suffix = "first") { return { checks: REQUIRED_CHECKS.map(category => ({ id: category, category, features: ["orders"], command: [process.execPath, "check.mjs", `coverage/mendix-migrate/${category}-${suffix}.json`], resultFile: `coverage/mendix-migrate/${category}-${suffix}.json` })) }; }

test("migration is an independent opt-in and supports explicit project selection", () => {
  for (const parse of [parseBootstrapArgs, args => parseUpdateArgs(["--apply", ...args])]) {
    assert.equal(parse([]).mendixMigrate, undefined);
    const options = parse(["--mendix-migrate", "--mendix-project", "App.mpr"]);
    assert.equal(options.mendixMigrate, true); assert.equal(options.mendix, undefined);
  }
});
test("rewrite routing recognizes Vietnamese and English while preserving research intent", () => {
  for (const request of ["Convert Mendix to Next.js", "Dựng lại Mendix bằng Go", "Migrate Mendix to Angular"]) { assert.equal(isMigrationRequest(request), true); assert.equal(inferTaskIntent(request), "implement"); }
  assert.equal(inferTaskIntent("Research only: convert Mendix to Next.js"), "investigate");
  assert.equal(isMigrationRequest("Fix a Mendix page"), false);
});
test("installed migration routing respects research-only requests", t => {
  const f = fixture(t);
  assert.equal(routeTask({ target: f.source, stateTarget: f.source, hint: "Convert this Mendix app to Next.js" }).workflow, "mendix_migrate");
  const research = routeTask({ target: f.source, stateTarget: f.source, hint: "Research only: convert this Mendix app to Next.js" });
  assert.notEqual(research.workflow, "mendix_migrate"); assert.equal(research.constraints.read_only, true);
});
test("source and nested targets cannot be selected and existing target work survives", t => {
  const f = fixture(t); assert.throws(() => start({ ...f, target: f.source }), /separate/);
  const nested = path.join(f.source, "new"); fs.mkdirSync(nested); assert.throws(() => start({ ...f, target: nested }), /separate/);
  fs.writeFileSync(path.join(f.target, "work.txt"), "preserve"); assert.throws(() => start(f), /empty/); assert.equal(fs.readFileSync(path.join(f.target, "work.txt"), "utf8"), "preserve");
});
test("startup preserves exact target technologies and refuses replacing a retained task", t => {
  const f = fixture(t), result = start(f); assert.deepEqual(result.stack, stack); assert.throws(() => start(f), /already bound/);
});
test("migration inspection cannot invoke source mutation tools", async t => {
  const f = fixture(t); start(f); await assert.rejects(inspectMigration(f.target, { tool: "mendix_apply" }), /reads only/);
});
test("specification refuses invented source evidence and duplicate feature identifiers", async t => {
  const f = fixture(t); start(f);
  const feature = { id: "x", summary: "X", acceptance: ["Y"], sources: ["missing.json"] };
  await assert.rejects(recordMigration(f.target, "specification", { features: [feature], gaps: [], excluded: [] }));
});
test("real subprocess checks require all categories and fresh assertion reports", async t => {
  const f = await prepared(t); const incomplete = checks(); incomplete.checks.pop();
  await assert.rejects(verifyMigration(f.target, incomplete), /Required check categories/);
  const result = await verifyMigration(f.target, checks()); assert.equal(result.status, "PASSED");
  assert.equal(result.verification.checks.length, REQUIRED_CHECKS.length);
  await assert.rejects(verifyMigration(f.target, checks()), /already exists/);
  assert.notEqual(migrationStatus(f.target).status, "PASSED");
});
test("failed assertions prevent completion then a corrected candidate can pass", async t => {
  const f = await prepared(t); fs.writeFileSync(path.join(f.target, "app.mjs"), "export const total = (q,p) => q+p;\n");
  assert.equal((await verifyMigration(f.target, checks())).status, "NOT_READY");
  fs.writeFileSync(path.join(f.target, "app.mjs"), "export const total = (q,p) => q*p;\n");
  assert.equal((await verifyMigration(f.target, checks("repaired"))).status, "PASSED");
});
for (const [name, report] of [["zero assertions", { schema: 1, assertions: 0, failures: 0, skipped: 0 }], ["skipped tests", { schema: 1, assertions: 1, failures: 0, skipped: 1 }], ["missing schema", { assertions: 1, failures: 0, skipped: 0 }]]) test(`${name} cannot satisfy completion`, async t => {
  const f = await prepared(t);
  const execute = async (_command, args) => { writeJson(f.target, args[1], report); return { code: 0, stdout: "", stderr: "" }; };
  assert.equal((await verifyMigration(f.target, checks(), { execute })).status, "NOT_READY");
});
test("fresh target edits invalidate completed verification without overwriting developer work", async t => {
  const f = await prepared(t); await verifyMigration(f.target, checks());
  fs.appendFileSync(path.join(f.target, "app.mjs"), "// developer change\n");
  assert.ok(migrationStatus(f.target).blockers.includes("VERIFICATION_STALE"));
});
test("source drift requires explicit review, preserves target files and invalidates plans", async t => {
  const f = await prepared(t); fs.appendFileSync(path.join(f.source, "App.mpr"), "new source");
  assert.ok(migrationStatus(f.target).blockers.includes("SOURCE_CHANGED"));
  await assert.rejects(inspectMigration(f.target), /SOURCE_CHANGED/);
  await assert.rejects(refreshMigration(f.target, { expectedRevision: "old", reason: "review" }), /changed again/);
  const { state } = loadTask(f.target);
  await refreshMigration(f.target, { expectedRevision: sourceRevision(state), reason: "New business rule needs implementation" });
  assert.ok(migrationStatus(f.target).blockers.includes("SPECIFICATION_REQUIRED"));
  assert.ok(fs.existsSync(path.join(f.target, "app.mjs")));
});
test("verification source or target changes during execution cannot certify completion", async t => {
  const f = await prepared(t);
  const execute = async (_command, args) => { fs.appendFileSync(path.join(f.source, "App.mpr"), "x"); writeJson(f.target, args[1], { schema: 1, assertions: 1, failures: 0, skipped: 0 }); return { code: 0, stdout: "", stderr: "" }; };
  const result = await verifyMigration(f.target, checks(), { execute }); assert.equal(result.verification.sourceStable, false); assert.notEqual(result.status, "PASSED");
});
test("path escape, symlink results and concurrent writers fail closed", async t => {
  const f = await prepared(t), input = checks(); input.checks[0].resultFile = "../outside.json";
  await assert.rejects(verifyMigration(f.target, input), /coverage/);
  fs.mkdirSync(path.join(f.target, "coverage")); fs.symlinkSync(f.source, path.join(f.target, "coverage/mendix-migrate"));
  await assert.rejects(verifyMigration(f.target, checks()), /symbolic/);
  await withLock(f.target, () => assert.rejects(recordMigration(f.target, "design", {}), /busy/));
});
test("interrupted verification retains an incomplete attempt and releases its lock", async t => {
  const f = await prepared(t);
  await assert.rejects(verifyMigration(f.target, checks(), { execute: async () => { throw new Error("interruption"); } }), /interruption/);
  assert.equal(migrationStatus(f.target).verification.status, "RUNNING");
  assert.equal((await verifyMigration(f.target, checks("resume"))).status, "PASSED");
});

test("migration installation preserves the model, survives repeated setup and rejects customized assets", async t => {
  const f = fixture(t), executable = path.join(f.source, "fixture-tool"); fs.writeFileSync(executable, "test executable");
  fs.mkdirSync(path.join(f.source, ".git"));
  const deps = { io: { log() {} }, provisionMxcli: async () => ({ path: executable, version: "v0.35.0", sha256: hash("test executable"), platform: process.platform, arch: process.arch }),
    provisionValidator: async () => ({ status: "UNAVAILABLE", writeReady: false }), probeBridge: async () => ({ status: "PASSED" }),
    execute: async (_command, args) => ({ code: 0, stdout: args.includes("STATUS") ? "Mendix Version: 11.13.0\nMPR Format: v1\n" : args.includes("show") ? '[{"Module":"App"}]' : "module App", stderr: "" }) };
  // Use a fresh optional reader, not the synthetic fixture installation.
  fs.rmSync(path.join(f.source, ".ai-agent-kit/mendix/installation.json"));
  await setupMendix({ target: f.source, adapters: ["codex"], mendixMigrate: true }, deps);
  const before = fs.readFileSync(path.join(f.source, "App.mpr"));
  const first = await setupMigration({ target: f.source, adapters: ["codex"] }, deps);
  const second = await setupMigration({ target: f.source, adapters: ["codex"] }, deps);
  assert.deepEqual(first, second); assert.deepEqual(fs.readFileSync(path.join(f.source, "App.mpr")), before);
  assert.equal(readState(f.source).writeReady, false);
  assert.equal(readState(f.source).readerOnly, true);
  assert.ok(fs.existsSync(path.join(f.source, ".agents/skills/mendix-migrate/SKILL.md")));
  assert.ok(fs.existsSync(path.join(f.source, ".agents/skills/mendix-migrate/references/analysis.md")));
  assert.equal(fs.existsSync(path.join(f.source, ".claude/skills/mendix-migrate/SKILL.md")), false);
  const recoveryPath = ".ai/rules/mendix-migrate.md", original = fs.readFileSync(path.join(f.source, recoveryPath), "utf8");
  const interrupted = "interrupted managed update";
  fs.writeFileSync(path.join(f.source, recoveryPath), interrupted);
  writeJson(f.source, ".ai-agent-kit/mendix-migrate/setup-journal.json", { schema: 1, files: [{ path: recoveryPath, before: original, after: interrupted }] });
  await setupMigration({ target: f.source, adapters: ["codex"] }, deps);
  assert.equal(fs.readFileSync(path.join(f.source, recoveryPath), "utf8"), original);
  assert.equal(fs.existsSync(path.join(f.source, ".ai-agent-kit/mendix-migrate/setup-journal.json")), false);
  const asset = path.join(f.source, ".ai/rules/mendix-migrate.md"); fs.appendFileSync(asset, "\nuser customization\n");
  await assert.rejects(setupMigration({ target: f.source, adapters: ["codex"] }, deps), /customized/);
  assert.match(fs.readFileSync(asset, "utf8"), /user customization/);
});

test("ordinary completion cannot bypass incomplete migration and delivery receipts bind ignored source/state", async t => {
  const f = await prepared(t), git = (...args) => execFileSync("git", args, { cwd: f.target, stdio: "ignore" });
  git("init", "-q"); git("config", "user.email", "fixture@example.invalid"); git("config", "user.name", "Fixture");
  fs.writeFileSync(path.join(f.target, ".gitignore"), ".ai-agent-kit/\ncoverage/\n");
  writeJson(f.target, ".ai/verification.json", { schema_version: 1, review_required: false, checks: [{ id: "test", command: process.execPath, args: ["-e", "process.exit(0)"], kind: "test", required: true, commit: true, parser: "exit", timeout_ms: 5000, tool_version: process.version }] });
  git("add", "."); git("commit", "-qm", "test: isolated completion fixture");
  createTask({ target: f.target, id: "TASK", goal: "Rebuild Mendix", orchestrate: false }); installVerificationPolicy({ target: f.target });
  assert.ok(verificationDecision({ target: f.target, id: "TASK" }).blockers.some(item => item.startsWith("Mendix rebuild:")));
  const before = deliveryInput(f.target, "TASK");
  await verifyMigration(f.target, checks()); const after = deliveryInput(f.target, "TASK"); assert.notEqual(after, before);
  assert.equal(verificationDecision({ target: f.target, id: "TASK" }).blockers.some(item => item.startsWith("Mendix rebuild:")), false);
  fs.appendFileSync(path.join(f.source, "App.mpr"), "ignored source drift");
  assert.notEqual(deliveryInput(f.target, "TASK"), after);
  assert.ok(verificationDecision({ target: f.target, id: "TASK" }).blockers.some(item => item.includes("SOURCE_CHANGED")));
});

test("source evidence tampering and specification edits invalidate a passed candidate", async t => {
  const f = await prepared(t); await verifyMigration(f.target, checks());
  const { state } = loadTask(f.target); state.design.api = "Different contract";
  writeJson(f.target, ".ai-agent-kit/mendix-migrate/task.json", state);
  assert.ok(migrationStatus(f.target).blockers.includes("VERIFICATION_STALE"));
  const ref = state.specification.features[0].sources[0];
  const evidence = JSON.parse(fs.readFileSync(path.join(f.target, ref), "utf8")); evidence.result.mdl = "Invented model";
  writeJson(f.target, ref, evidence);
  assert.throws(() => migrationStatus(f.target), /evidence changed/);
});

test("concurrent contract edits are preserved and cannot be certified", async t => {
  const f = await prepared(t); let first = true;
  const execute = async (_command, args) => {
    if (first) { first = false; const { state } = loadTask(f.target); state.design.api = "User edit while running"; writeJson(f.target, ".ai-agent-kit/mendix-migrate/task.json", state); }
    writeJson(f.target, args[1], { schema: 1, assertions: 1, failures: 0, skipped: 0 });
    return { code: 0, stdout: "", stderr: "" };
  };
  await assert.rejects(verifyMigration(f.target, checks(), { execute }), /contract changed/);
  assert.equal(loadTask(f.target).state.design.api, "User edit while running");
  assert.equal(migrationStatus(f.target).status, "NOT_READY");
});

test("check identifiers cannot collide after evidence path normalization", async t => {
  const f = await prepared(t), input = checks(); input.checks[0].id = "a/b";
  await assert.rejects(verifyMigration(f.target, input), /Check id/);
});

test("explicit source task links gate source-host completion and bind sibling target drift", async t => {
  const f = await prepared(t), task = { id: "SOURCE", workflow_routing: { workflow: "mendix_migrate" } };
  writeJson(f.source, ".ai-agent-kit/runtime/tasks/SOURCE.json", task);
  assert.deepEqual(migrationAdmission(f.source, task).blockers, ["MIGRATION_TARGET_REQUIRED"]);
  await assert.rejects(linkMigration(f.target, { sourceTask: "latest" }), /ENOENT/);
  await linkMigration(f.target, { sourceTask: "SOURCE" }); await linkMigration(f.target, { sourceTask: "SOURCE" });
  assert.notEqual(migrationAdmission(f.source, task).status, "PASSED");
  await verifyMigration(f.target, checks());
  assert.equal(migrationAdmission(f.source, task).status, "PASSED");
  const before = migrationInput(f.source, "SOURCE");
  fs.appendFileSync(path.join(f.target, "app.mjs"), "// sibling target edit\n");
  assert.notDeepEqual(migrationInput(f.source, "SOURCE"), before);
  assert.ok(migrationAdmission(f.source, task).blockers.includes("VERIFICATION_STALE"));
  const binding = JSON.parse(fs.readFileSync(path.join(f.source, ".ai-agent-kit/mendix-migrate/bindings/SOURCE.json"), "utf8")); binding.migration = "other-migration";
  writeJson(f.source, ".ai-agent-kit/mendix-migrate/bindings/SOURCE.json", binding);
  assert.throws(() => migrationAdmission(f.source, task), /binding changed/);
  await assert.rejects(linkMigration(f.target, { sourceTask: "SOURCE" }), /already bound/);
});

test("source-host ordinary verification cannot complete an unlinked rebuild", async t => {
  const f = await prepared(t), git = (...args) => execFileSync("git", args, { cwd: f.source, stdio: "ignore" });
  git("init", "-q"); git("config", "user.email", "fixture@example.invalid"); git("config", "user.name", "Fixture");
  fs.writeFileSync(path.join(f.source, ".gitignore"), ".ai-agent-kit/\n");
  writeJson(f.source, ".ai/verification.json", { schema_version: 1, review_required: false, checks: [{ id: "test", command: process.execPath, args: ["-e", "process.exit(0)"], kind: "test", required: true, commit: true, parser: "exit", timeout_ms: 5000, tool_version: process.version }] });
  git("add", "."); git("commit", "-qm", "test: isolated source host fixture");
  const sourceTask = createTask({ target: f.source, id: "SOURCE", goal: "Convert this Mendix app to Next.js", orchestrate: false });
  sourceTask.workflow_routing = { status: "READY", workflow: "mendix_migrate", target: f.source, workspace_root: f.source, task_intent: "implement", scope: "existing_project" };
  writeJson(f.source, ".ai-agent-kit/runtime/tasks/SOURCE.json", sourceTask);
  installVerificationPolicy({ target: f.source });
  assert.ok(verificationDecision({ target: f.source, id: "SOURCE" }).blockers.some(item => item.includes("MIGRATION_TARGET_REQUIRED")));
  await linkMigration(f.target, { sourceTask: "SOURCE" });
  assert.ok(verificationDecision({ target: f.source, id: "SOURCE" }).blockers.some(item => item.startsWith("Mendix rebuild:")));
  await verifyMigration(f.target, checks());
  assert.equal(verificationDecision({ target: f.source, id: "SOURCE" }).blockers.some(item => item.startsWith("Mendix rebuild:")), false);
  const before = deliveryInput(f.source, "SOURCE");
  fs.appendFileSync(path.join(f.target, "app.mjs"), "// change ignored sibling\n");
  assert.notEqual(deliveryInput(f.source, "SOURCE"), before);
  assert.ok(verificationDecision({ target: f.source, id: "SOURCE" }).blockers.some(item => item.includes("VERIFICATION_STALE")));
});

test("new migrations require analysis and reject invented, stale and tampered graph evidence", async t => {
  const f = fixture(t); start(f);
  assert(migrationStatus(f.target).blockers.includes("ANALYSIS_REQUIRED"));
  const read = await inspectMigration(f.target, {}, { call: async () => ({ revision: sourceRevision(loadTask(f.target).state), mdl: "Orders" }) });
  const input = graph(sourceRevision(loadTask(f.target).state), read.evidenceRef);
  const bad = structuredClone(input); bad.nodes[0].sources = ["missing.json"];
  await assert.rejects(recordMigration(f.target, "analyze", bad), /evidence reference/);
  bad.nodes[0].sources = [read.evidenceRef]; bad.sourceRevision = "f".repeat(64);
  await assert.rejects(recordMigration(f.target, "analyze", bad), /stale/);
  await recordMigration(f.target, "analyze", input);
  assert(migrationStatus(f.target).blockers.includes("OBLIGATIONS_UNMAPPED"));
  assert.deepEqual(inspectAnalysis(f.target, { kind: "trace", node: "Orders.Save" }).trace, ["Orders.Page", "Orders.Save"]);
  const retained = JSON.parse(fs.readFileSync(path.join(f.target, read.evidenceRef), "utf8")); retained.result.mdl = "tampered";
  writeJson(f.target, read.evidenceRef, retained);
  assert.throws(() => inspectAnalysis(f.target), /changed or is stale/);
});
test("renewing analysis invalidates design, implementation and checks, while source refresh clears it", async t => {
  const f = await prepared(t); await verifyMigration(f.target, checks());
  const input = loadTask(f.target).state.analysis;
  input.coverage.dynamic.status = "PARTIAL";
  const result = await recordMigration(f.target, "analyze", input);
  assert(result.blockers.includes("ANALYSIS_INCOMPLETE"));
  assert(result.blockers.includes("DESIGN_REQUIRED"));
  assert(result.blockers.includes("FEATURES_INCOMPLETE"));
  assert(result.blockers.includes("VERIFICATION_REQUIRED"));
  await assert.rejects(verifyMigration(f.target, checks("blocked-analysis")), /not ready/);
  fs.appendFileSync(path.join(f.source, "App.mpr"), "changed");
  await refreshMigration(f.target, { expectedRevision: sourceRevision(loadTask(f.target).state), reason: "Review source update" });
  assert(migrationStatus(f.target).blockers.includes("ANALYSIS_REQUIRED"));
  assert.equal(loadTask(f.target).state.analysis, undefined);
});

test("custom source evidence is read-only, bounded and detects drift outside model snapshot directories", async t => {
  const f = fixture(t); start(f);
  fs.mkdirSync(path.join(f.source, "legacy-ui")); fs.writeFileSync(path.join(f.source, "legacy-ui/old.js"), "export const unused=1;\n");
  const read = await inspectMigration(f.target, { tool: "source_file", arguments: { path: "legacy-ui/old.js" } });
  assert.equal(read.content, "export const unused=1;\n");
  await recordMigration(f.target, "analyze", graph(sourceRevision(loadTask(f.target).state), read.evidenceRef));
  await assert.rejects(inspectMigration(f.target, { tool: "source_file", arguments: { path: "../outside.js" } }), /hidden/);
  fs.symlinkSync(path.join(f.source, "legacy-ui/old.js"), path.join(f.source, "linked.js"));
  await assert.rejects(inspectMigration(f.target, { tool: "source_file", arguments: { path: "linked.js" } }), /symbolic/);
  fs.writeFileSync(path.join(f.source, "huge.js"), "x".repeat(512 * 1024 + 1));
  await assert.rejects(inspectMigration(f.target, { tool: "source_file", arguments: { path: "huge.js" } }), /bounded/);
  fs.appendFileSync(path.join(f.source, "legacy-ui/old.js"), "// changed\n");
  assert.throws(() => inspectAnalysis(f.target), /SOURCE_EVIDENCE_CHANGED/);
});

test("all six categories passing cannot conceal an unexecuted obligation case", async t => {
  const f = await prepared(t);
  const execute = async (_command, args) => { writeJson(f.target, args[1], { schema: 1, assertions: 4, failures: 0, skipped: 0, obligations: [{ id: "create-order", case: "positive", status: "PASSED" }] }); return { code: 0, stdout: "", stderr: "" }; };
  const result = await verifyMigration(f.target, checks("missing-cases"), { execute });
  assert(result.verification.checks.every(check => check.status === "PASSED"));
  assert.equal(result.verification.status, "FAILED");
  assert.equal(result.verification.missingObligations.length, 3);
  assert.equal((await verifyMigration(f.target, checks("all-cases"))).status, "PASSED");
});

test("ignored outputs cannot satisfy implementation checkpoints and missing source blocks reverification", async t => {
  const f = await prepared(t);
  for (const dir of ['coverage','build','dist','.ai-agent-kit']) {
    fs.mkdirSync(path.join(f.target,dir),{recursive:true});fs.writeFileSync(path.join(f.target,dir,'fake.mjs'),'export const fake=1;');
    await assert.rejects(recordMigration(f.target,'checkpoint',{feature:'orders',status:'IMPLEMENTED',files:[dir+'/fake.mjs'],next:'Verify'}),/retained application source/);
  }
  fs.unlinkSync(path.join(f.target,'app.mjs'));
  assert(migrationStatus(f.target).blockers.includes('IMPLEMENTATION_FILES_MISSING'));
  await assert.rejects(verifyMigration(f.target,checks('removed-implementation')),/IMPLEMENTATION_FILES_MISSING/);
});

test("migration rejects assertion counts outside the exact integer range", async t => {
  const f = await prepared(t);
  const runner = path.join(f.target, "check.mjs");
  fs.writeFileSync(runner, fs.readFileSync(runner, "utf8").replace("assertions:4", "assertions:9007199254740992"));
  const result = await verifyMigration(f.target, checks("unsafe-count"));
  assert.notEqual(result.status, "PASSED");
  assert.ok(result.verification.checks.every(check => check.status === "FAILED"));
});
