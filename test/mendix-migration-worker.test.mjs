import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { migrationTelemetry, migrationTrialPrompt, runMigrationTrial, validateMigrationTrial } from "../scripts/benchmarks/mendix-migration-worker.mjs";

const event = value => JSON.stringify(value);
const completed = { type: "turn.completed", usage: { input_tokens: 100, cached_input_tokens: 60, output_tokens: 20 } };
const emit = value => `console.log(${JSON.stringify(event(value))});`;

function fixture(t, body = `${emit(completed)}`) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "migration worker fixture "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sourceDir = path.join(root, "source"), targetDir = path.join(root, "target"), fake = path.join(root, "fake-codex.mjs");
  fs.mkdirSync(sourceDir); fs.mkdirSync(targetDir);
  fs.writeFileSync(path.join(sourceDir, "fixture.mpr"), "Synthetic worker fixture; not Mendix runtime proof");
  fs.writeFileSync(fake, `import fs from "node:fs";\nlet prompt = ""; for await (const chunk of process.stdin) prompt += chunk;\n${body}\n`);
  return { root, fake, config: { id: "synthetic-worker-test", codex: process.execPath, codexPrefixArgs: [fake], sourceDir, targetDir,
    outputDir: path.join(root, "private-output"), model: "fixture-requested", provider: "openai", reasoningEffort: "high", timeoutMs: 5000,
    stack: { frontend: "React", backend: "Python", database: "SQLite" }, prompt: "Reconstruct the supplied fixture's behavior." } };
}

test("migration telemetry preserves absent identity and usage rather than inventing zeros", () => {
  const r = migrationTelemetry(event({ type: "turn.completed" }));
  assert.equal(r.completedTurns, 1);
  assert.equal(r.completedTurnUsage, null);
  assert.deepEqual(r.reportedUsage, [{ completedTurn: 1, usage: null }]);
  assert.equal(r.resolvedIdentity.status, "NOT_REPORTED");
  assert.equal(r.resolvedIdentity.model, null);
});

test("migration telemetry separates malformed JSONL and unsafe usage from completed turns", () => {
  const r = migrationTelemetry(`not-json\n${event(completed)}\n${event({ type: "turn.failed", error: "fixture" })}\n`);
  assert.equal(r.parseErrors.length, 1);
  assert.equal(r.parseErrors[0].line, 1);
  assert.match(r.parseErrors[0].sha256, /^[a-f0-9]{64}$/);
  assert.equal(r.failedTurns, 1);
  assert.deepEqual(r.completedTurnUsage, completed.usage);
  assert.equal(migrationTelemetry(event({ type: "turn.completed", usage: { input_tokens: Number.MAX_SAFE_INTEGER, output_tokens: 1 } })).completedTurnUsage, null);
  assert.equal(migrationTelemetry(event({ type: "turn.completed", usage: { input_tokens: -1, output_tokens: 1 } })).completedTurnUsage, null);
});

test("migration telemetry counts cached input once and uses only reported identity metadata", () => {
  const r = migrationTelemetry([event({ type: "item.completed", item: { text: "model is imaginary-model", model: "untrusted-prose" } }),
    event({ type: "session_meta", payload: { model: "fixture-reported-snapshot", model_provider: "fixture-provider" } }),
    event(completed), event({ type: "turn.completed", usage: { input_tokens: 50, cached_input_tokens: 10, output_tokens: 5 } })].join("\n"));
  assert.deepEqual(r.completedTurnUsage, { input_tokens: 150, cached_input_tokens: 70, output_tokens: 25 });
  assert.equal(r.resolvedIdentity.status, "CODEX_EVENT_REPORTED");
  assert.equal(r.resolvedIdentity.model, "fixture-reported-snapshot");
  assert.equal(r.resolvedIdentity.observations[0].provider, "fixture-provider");
});

test("migration worker validates fresh disjoint workspaces, bounded budget and safe argv data", t => {
  const f = fixture(t);
  assert.throws(() => validateMigrationTrial({ ...f.config, targetDir: f.config.sourceDir }), /must not overlap/);
  assert.throws(() => validateMigrationTrial({ ...f.config, outputDir: path.join(f.config.sourceDir, "logs") }), /must not overlap/);
  assert.throws(() => validateMigrationTrial({ ...f.config, timeoutMs: 3600001 }), /timeoutMs/);
  assert.throws(() => validateMigrationTrial({ ...f.config, model: "--dangerously-bypass-approvals-and-sandbox" }), /requested model/);
  assert.throws(() => validateMigrationTrial({ ...f.config, codexPrefixArgs: ["bad\0argument"] }), /codexPrefixArgs/);
  fs.writeFileSync(path.join(f.config.targetDir, "old-app.txt"), "preserve");
  assert.throws(() => validateMigrationTrial(f.config), /must be empty/);
  assert.equal(fs.readFileSync(path.join(f.config.targetDir, "old-app.txt"), "utf8"), "preserve");
});

test("migration prompt permits full-stack reconstruction and keeps grading external", t => {
  const f = fixture(t), prompt = migrationTrialPrompt(validateMigrationTrial(f.config));
  assert.match(prompt, /dependency manifests/);
  assert.match(prompt, /ordinary system executables/);
  assert.match(prompt, /Local loopback APIs, browser sessions and databases/);
  assert.match(prompt, /External network services.*forbidden/);
  assert.match(prompt, /Do not read hidden graders/);
  assert.match(prompt, /ungraded candidate/);
  assert.doesNotMatch(prompt, /package manifests.*immutable/);
});

test("synthetic subprocess records raw events, frozen candidate and requested versus reported identity", async t => {
  const f = fixture(t, `fs.writeFileSync("app.txt", "fixture product");\n${emit({ type: "thread.started", thread_id: "fixture", model: "fixture-reported" })}\n${emit(completed)}`);
  fs.mkdirSync(path.join(f.config.targetDir, ".git"));
  const r = await runMigrationTrial(f.config);
  assert.equal(r.status, "COMPLETED");
  assert.equal(r.migrationOutcome, "NOT_GRADED");
  assert.equal(r.requestedIdentity.model, "fixture-requested");
  assert.equal(r.resolvedIdentity.model, "fixture-reported");
  assert.equal(r.sourceStable, true);
  assert.equal(r.totalTokens, 120);
  assert.equal(r.costUsd, null);
  assert.equal(r.exitCode, 0);
  assert.match(r.targetSha256, /^[a-f0-9]{64}$/);
  assert.match(r.artifactDigests.eventsSha256, /^[a-f0-9]{64}$/);
  assert.equal(fs.readFileSync(path.join(f.config.outputDir, "events.jsonl"), "utf8").trim().split("\n").length, 2);
  const invocation = JSON.parse(fs.readFileSync(path.join(f.config.outputDir, "invocation.json")));
  assert.equal(invocation.args[0], f.fake);
  assert(invocation.args.includes("--ignore-user-config"));
  assert(!invocation.args.includes("--dangerously-bypass-approvals-and-sandbox"));
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.config.outputDir, "target-freeze.json"))).files[0].file, "app.txt");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.config.outputDir, "telemetry-errors.json"))), []);
  const freshTarget = path.join(f.root, "another-empty-target");
  fs.mkdirSync(freshTarget);
  await assert.rejects(runMigrationTrial({ ...f.config, targetDir: freshTarget }), /already exists/);
});

test("synthetic failure keeps actual partial completed-turn usage separate from complete-run usage", async t => {
  const f = fixture(t, `${emit(completed)}\n${emit({ type: "turn.failed", error: "synthetic failure" })}\nconsole.error("retained fixture diagnostic"); process.exitCode = 1;`);
  const r = await runMigrationTrial(f.config);
  assert.equal(r.status, "FAILED");
  assert.equal(r.exitCode, 1);
  assert.equal(r.agentCompleted, false);
  assert.equal(r.usage, null);
  assert.equal(r.totalTokens, null);
  assert.deepEqual(r.completedTurnUsage, completed.usage);
  assert.match(fs.readFileSync(path.join(f.config.outputDir, "stderr.log"), "utf8"), /retained fixture diagnostic/);
});

test("synthetic malformed output cannot silently become a successful telemetry record", async t => {
  const f = fixture(t, `console.log("bad fixture JSONL");\n${emit(completed)}`);
  const r = await runMigrationTrial(f.config);
  assert.equal(r.status, "FAILED");
  assert.equal(r.exitCode, 0);
  assert.equal(r.parseErrors.length, 1);
  assert.equal(r.usage, null);
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.config.outputDir, "telemetry-errors.json"))).length, 1);
});

test("synthetic timeout and unavailable executable have different retained statuses", async t => {
  const f = fixture(t, `${emit({ type: "thread.started", thread_id: "fixture" })}\nsetInterval(() => {}, 1000);`);
  f.config.timeoutMs = 200;
  const timed = await runMigrationTrial(f.config);
  assert.equal(timed.status, "TIMED_OUT");
  assert.equal(timed.spawned, true);
  assert.equal(timed.usage, null);
  assert.equal(timed.timedOut, true);
  const unavailable = fixture(t);
  unavailable.config.codex = path.join(unavailable.root, "missing-codex-executable");
  const absent = await runMigrationTrial(unavailable.config);
  assert.equal(absent.status, "NOT_RUN");
  assert.equal(absent.spawned, false);
  assert.equal(absent.spawnError.code, "ENOENT");
  assert.equal(absent.totalTokens, null);
});

test("a writer exiting zero on termination cannot turn an expired budget into completion", async t => {
  const f = fixture(t, `process.on('SIGTERM',()=>process.exit(0));\n${emit(completed)}\nsetInterval(()=>{},1000);`);
  f.config.timeoutMs = 2000;
  const result = await runMigrationTrial(f.config);
  assert.equal(result.status, "TIMED_OUT");
  assert.equal(result.agentCompleted, false);
  assert.equal(result.usage, null);
  assert.equal(result.totalTokens, null);
  assert.equal(result.completedTurns, 1);
  if (process.platform !== "win32") assert.equal(result.exitCode, 0);
});

test("synthetic writer source drift is retained and invalidates an otherwise completed trial", async t => {
  const f = fixture(t);
  fs.writeFileSync(f.fake, `import fs from "node:fs"; for await (const chunk of process.stdin) {}\nfs.writeFileSync(${JSON.stringify(path.join(f.config.sourceDir, "fixture.mpr"))}, "changed by fixture");\n${emit(completed)}`);
  const r = await runMigrationTrial(f.config);
  assert.equal(r.agentCompleted, true);
  assert.equal(r.status, "FAILED");
  assert.equal(r.sourceStable, false);
  const before = JSON.parse(fs.readFileSync(path.join(f.config.outputDir, "source-before.json")));
  const after = JSON.parse(fs.readFileSync(path.join(f.config.outputDir, "source-after.json")));
  assert.notEqual(before.sha256, after.sha256);
});

test("synthetic kit arm supplies read-only context and detects kit drift", async t => {
  const f = fixture(t), kitDir = path.join(f.root, "kit");
  fs.mkdirSync(kitDir); fs.writeFileSync(path.join(kitDir, "SKILL.md"), "Synthetic kit context");
  f.config.kitDir = kitDir;
  assert.match(migrationTrialPrompt(validateMigrationTrial(f.config)), /Installed migration kit context \(read only\)/);
  fs.writeFileSync(f.fake, `import fs from "node:fs"; for await (const chunk of process.stdin) {}\nfs.writeFileSync(${JSON.stringify(path.join(kitDir, "SKILL.md"))}, "changed by fixture");\n${emit(completed)}`);
  const r = await runMigrationTrial(f.config);
  assert.equal(r.sourceStable, true);
  assert.equal(r.kitStable, false);
  assert.equal(r.status, "FAILED");
});
