import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const sourceRoot = fs.realpathSync(process.argv[2]);
const out = path.resolve(process.argv[3]);
const packed = process.argv[4] === "packed";
fs.mkdirSync(out, { recursive: true });
const { writeJson, loadTask } = await import(pathToFileURL(path.join(sourceRoot, "mendix-migrate/state.mjs")));
const { SEMANTIC_DOMAINS } = await import(pathToFileURL(path.join(sourceRoot, "mendix-migrate/semantics.mjs")));
const hash = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
let count = 0, assertions = 0;
const checks = [];
const check = (condition, message) => { assertions++; assert(condition, message); };
function event(name, data = {}) {
  const item = { name, ...data }; checks.push(item);
  fs.appendFileSync(path.join(out, "events.jsonl"), JSON.stringify(item) + "\n");
  console.log(JSON.stringify(item));
}
const source = path.join(out, "source"), target = path.join(out, "target");
fs.mkdirSync(source); fs.mkdirSync(target);
const model = Buffer.from("Explicit synthetic host-guard fixture. This is not a valid Mendix model or an app migration benchmark.\n");
fs.writeFileSync(path.join(source, "Fixture.mpr"), model);
fs.writeFileSync(path.join(source, "fixture-facts.json"), JSON.stringify({ fixture: true, field: { type: "signed32", owner: "Fixture.Field" }, qualification: "Synthetic local guard qualification, not source runtime behavior" }));
let helper;
if (packed) {
  execFileSync("git", ["init", "-q", source], { stdio: "pipe" });
  const { setupMendix } = await import(pathToFileURL(path.join(sourceRoot, "mendix/setup.mjs")));
  const { setupMigration } = await import(pathToFileURL(path.join(sourceRoot, "mendix-migrate/setup.mjs")));
  const executable = path.join(out, "fixture-tool"); fs.writeFileSync(executable, "synthetic provisioner identity, not mxcli\n");
  await setupMendix({ target: source, adapters: ["codex"], mendixMigrate: true }, {
    io: { log(message) { fs.appendFileSync(path.join(out, "setup.log"), message + "\n"); } },
    provisionMxcli: async () => ({ path: executable, version: "v0.35.0", sha256: hash(fs.readFileSync(executable)), platform: process.platform, arch: process.arch }),
    provisionValidator: async () => ({ status: "UNAVAILABLE", writeReady: false }),
    probeBridge: async () => ({ status: "PASSED" }),
    execute: async (_command, args) => ({ code: 0, stdout: args.includes("STATUS") ? "Mendix Version: 11.13.0\nMPR Format: v1\n" : args.includes("show") ? '[{"Module":"Fixture"}]' : "module Fixture", stderr: "" })
  });
  await setupMigration({ target: source, adapters: ["codex"] }, { io: { log(message) { fs.appendFileSync(path.join(out, "setup.log"), message + "\n"); } } });
  helper = path.join(source, ".ai-agent-kit/mendix-migrate/cli.mjs");
  const installation = JSON.parse(fs.readFileSync(path.join(source, ".ai-agent-kit/mendix/installation.json")));
  const manifest = JSON.parse(fs.readFileSync(path.join(source, installation.runtimeBundle.relativePath, "bundle.json")));
  check(manifest.files.some(item => item.file === "src/mendix-migrate/semantics.mjs"), "native bundle must include semantic engine");
  check(fs.existsSync(path.join(source, ".agents/skills/mendix-migrate/references/semantics.md")), "installed adapter must include semantic reference");
  check(fs.readFileSync(path.join(source, ".agents/skills/mendix-migrate/SKILL.md"), "utf8").includes("semantics"), "installed skill must route semantic workflow");
  event("packed-install", { nativeSQLiteSetupProbe: "PASSED", newReferenceInstalled: true, runtimeBundle: installation.runtimeBundle.id });
} else {
  writeJson(source, ".ai-agent-kit/mendix/installation.json", { schema: 1, project: "Fixture.mpr", readReady: true, identity: { version: "11.13.0" } });
  writeJson(source, ".ai-agent-kit/mendix-migrate/installation.json", { schema: 1, enabled: true });
  helper = path.join(out, "helper.mjs");
  fs.writeFileSync(helper, `import {runMigrationCli} from ${JSON.stringify(pathToFileURL(path.join(sourceRoot, "mendix-migrate/cli.mjs")).href)};try{process.exitCode=await runMigrationCli(process.argv.slice(2));}catch(error){console.error(error.message);process.exitCode=1;}\n`);
}
function cli(action, input, selected = target, expectedFailure = false) {
  const args = [helper, action, "--source", source, "--target", selected];
  const number = String(++count).padStart(3, "0");
  if (input !== undefined) { const file = path.join(out, `${number}-${action}-input.json`); fs.writeFileSync(file, JSON.stringify(input)); args.push("--file", file); }
  const result = spawnSync(process.execPath, args, { cwd: source, encoding: "utf8", timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
  fs.writeFileSync(path.join(out, `${number}-${action}-stdout.json`), result.stdout ?? "");
  fs.writeFileSync(path.join(out, `${number}-${action}-stderr.log`), result.stderr ?? "");
  if (expectedFailure) check(result.status !== 0, `${action} must fail`);
  else assert.equal(result.status, 0, `${action}: ${result.stderr}`);
  return result.stdout?.trim() ? JSON.parse(result.stdout) : { error: result.stderr?.trim() };
}
const stack = { frontend: "Next.js", backend: "Go", database: "PostgreSQL" };
function graph(revision, ref) {
  const sources = [ref];
  return { schema: 1, sourceRevision: revision, coverage: Object.fromEntries(["inventory", "entrypoints", "references", "dynamic"].map(key => [key, { status: "COMPLETE", reason: "Explicit synthetic guard fixture only", sources }])), nodes: [{ id: "Fixture.Field", kind: "entity", entrypoint: true, disposition: "KEEP", reason: "Synthetic input contract", sources, obligations: [{ id: "fixture-input", summary: "Preserve the synthetic input contract", features: ["input"], cases: ["positive"] }] }], edges: [], unknowns: [] };
}
function profile(revision, ref, facts = 1, metadataBytes = 0) {
  return { schema: 1, sourceRevision: revision, coverage: Object.fromEntries(Object.keys(SEMANTIC_DOMAINS).map(key => [key, { status: key === "integer" ? "COMPLETE" : "NOT_APPLICABLE", reason: "Cited synthetic guard scope, not real app capability discovery", sources: [ref] }])), facts: Array.from({ length: facts }, (_, index) => ({ id: "field-" + index, domain: "integer", owner: "Fixture.Field", features: ["input"], sources: [ref], settings: { signedBits: 32, metadata: "x".repeat(metadataBytes) } })) };
}
function prepare(selected = target, facts = 1, metadataBytes = 0) {
  cli("start", { stack, request: "Synthetic host-guard qualification, not an actual Mendix migration" }, selected);
  const read = cli("inspect", { tool: "source_file", arguments: { path: "fixture-facts.json" } }, selected);
  const revision = loadTask(selected).state.source.revision;
  cli("analyze", graph(revision, read.evidenceRef), selected);
  cli("specification", { features: [{ id: "input", summary: "Synthetic input contract", acceptance: ["Exercise signed integer domain"], sources: [read.evidenceRef] }], excluded: [], gaps: [] }, selected);
  cli("semantics", profile(revision, read.evidenceRef, facts, metadataBytes), selected);
  return read.evidenceRef;
}
const ref = prepare();
let state = loadTask(target).state;
cli("baseline", { schema: 1, planDigest: state.semanticPlan.digest, observations: state.semanticPlan.cases.map(item => ({ id: item.id, origin: "MODEL_DERIVED", expected: true, comparison: "EXACT", reason: "Synthetic predicate expectation; not observed Mendix runtime", sources: [ref] })) });
cli("design", { architecture: "Synthetic isolated predicate", api: "No product API; component fixture only", data: "No product database; component fixture only", authorization: "No product auth; component fixture only", operations: "Disposable local subprocesses", decisions: ["Qualify host guards only"] });
const implementation = correct => `export const validInteger=value=>Number.isInteger(value)&&value>=-2147483648${correct ? "&&value<=2147483647" : ""};\n`;
fs.writeFileSync(path.join(target, "app.mjs"), implementation(true));
const runner = `import fs from 'node:fs';import assert from 'node:assert/strict';import {validInteger} from './app.mjs';const [category,resultFile]=process.argv.slice(2);let assertions=0;function expect(value){assert(value);assertions++;}expect(validInteger(0));const state=JSON.parse(fs.readFileSync('.ai-agent-kit/mendix-migrate/task.json'));const semantic=category==='behavior'?state.semanticPlan.cases.map(item=>({id:item.id,actual:item.id.endsWith(':bounds')?validInteger(-2147483648)&&validInteger(2147483647)&&!validInteger(2147483648):!validInteger(.5)&&!validInteger(true)})):[];if(semantic.length){expect(typeof semantic[0].actual==='boolean');expect(typeof semantic[1].actual==='boolean');}const report={schema:1,assertions,failures:0,skipped:0,qualification:'SYNTHETIC_HOST_GUARD_FIXTURE_NOT_APP_BENCHMARK',...(category==='behavior'?{obligations:[{id:'fixture-input',case:'positive',status:'PASSED'}],semantics:{planDigest:state.semanticPlan.digest,baselineDigest:state.semanticBaseline.digest,observations:semantic}}:{})};fs.mkdirSync('coverage/mendix-migrate',{recursive:true});fs.writeFileSync(resultFile,JSON.stringify(report));\n`;
fs.writeFileSync(path.join(target, "runner.mjs"), runner);
cli("checkpoint", { feature: "input", status: "IMPLEMENTED", files: ["app.mjs"], next: "Run synthetic guard qualification" });
function verifyRound(name, failure = false) {
  return cli("verify", { checks: ["build", "behavior", "authorization", "browser", "database", "independence"].map(category => ({ id: category, category, features: ["input"], command: [process.execPath, "runner.mjs", category, `coverage/mendix-migrate/${name}-${category}.json`], resultFile: `coverage/mendix-migrate/${name}-${category}.json` })) }, target, failure);
}
let result = verifyRound("positive");
check(result.status === "PASSED", "synthetic positive guards must pass");
check(result.verification.semantics.sourceRuntimeParity.status === "UNVERIFIED", "synthetic model-derived outcomes must not claim observed source runtime");
event("positive-subprocess-guards", { status: result.status, semanticCases: result.verification.semantics.total, sourceRuntimeParity: result.verification.semantics.sourceRuntimeParity.status });
fs.writeFileSync(path.join(target, "app.mjs"), implementation(false));
result = verifyRound("wrong-outcome", true);
check(result.verification.checks.find(item => item.category === "behavior").status === "FAILED", "mismatching check must fail");
check(result.verification.semantics.counts.FAILED === 1, "observed mismatch must remain failed, not missing");
check(result.verification.semantics.counterexamples.length === 1, "mismatch must retain counterexample");
event("wrong-outcome", { status: result.status, behaviorCheck: "FAILED", failedCases: result.verification.semantics.counts.FAILED, counterexamples: result.verification.semantics.counterexamples.length });
fs.writeFileSync(path.join(target, "app.mjs"), implementation(true)); result = verifyRound("repaired");
check(result.status === "PASSED", "repair must pass same frozen baseline");
state = loadTask(target).state;
const snapshotFile = path.join(target, state.semanticSnapshot), snapshotBytes = fs.readFileSync(snapshotFile);
fs.unlinkSync(snapshotFile); cli("gate", undefined, target, true); fs.writeFileSync(snapshotFile, snapshotBytes);
const tampered = JSON.parse(snapshotBytes); tampered.baseline.observations[0].expected = false;
fs.writeFileSync(snapshotFile, JSON.stringify(tampered)); cli("gate", undefined, target, true); fs.writeFileSync(snapshotFile, snapshotBytes);
check(cli("gate").status === "PASSED", "restored exact snapshot must recover qualification");
event("frozen-snapshot", { deletion: "REJECTED", changedExpected: "REJECTED", restored: "PASSED" });
const originalAppHash = hash(fs.readFileSync(path.join(target, "app.mjs")));
cli("refresh", { expectedRevision: state.source.revision, reason: "Explicit same-revision component review; retain previous frozen evidence" });
state = loadTask(target).state;
const archived = state.history.findLast(item => item.kind === "semantic-rebaseline");
check(archived.snapshot && fs.existsSync(path.join(target, archived.snapshot)), "rebaseline history must retain full snapshot ref");
check(hash(fs.readFileSync(path.join(target, archived.snapshot))) === hash(snapshotBytes), "rebaseline archive must retain exact bytes");
check(hash(fs.readFileSync(path.join(target, "app.mjs"))) === originalAppHash, "refresh must preserve target code");
event("explicit-rebaseline", { snapshotPreserved: true, applicationPreserved: true });
const largeTarget = path.join(out, "large-target"); fs.mkdirSync(largeTarget);
const largeRef = prepare(largeTarget, 800, 1500), stateFile = path.join(largeTarget, ".ai-agent-kit/mendix-migrate/task.json");
state = loadTask(largeTarget).state;
const beforeBytes = fs.readFileSync(stateFile), beforeHash = hash(beforeBytes);
const largeBaseline = { schema: 1, planDigest: state.semanticPlan.digest, observations: state.semanticPlan.cases.map(item => ({ id: item.id, origin: "MODEL_DERIVED", expected: "y".repeat(2500), comparison: "EXACT", sources: [largeRef], reason: "Synthetic size-bound fixture" })) };
const rejection = cli("baseline", largeBaseline, largeTarget, true);
check(rejection.error.includes("8 MiB limit"), "oversized combined record must be rejected before replacement");
check(hash(fs.readFileSync(stateFile)) === beforeHash, "oversize rejection must preserve prior task bytes");
check(loadTask(largeTarget).state.semanticBaseline === undefined, "prior task must remain readable and resume before baseline");
event("oversize-record", { standaloneBaselineBytes: Buffer.byteLength(JSON.stringify(largeBaseline)), priorTaskBytes: beforeBytes.length, rejected: true, oldTaskPreserved: true, error: rejection.error });
check(fs.readFileSync(path.join(source, "Fixture.mpr")).equals(model), "source fixture bytes must remain unchanged");
const summary = { schema: 1, qualification: "SYNTHETIC_HOST_GUARD_COMPONENT_ONLY_NOT_ACTUAL_MENDIX_MIGRATION", packed, sourceRoot, node: process.version, assertions, cliCalls: count, events: checks, sourceStable: true, status: "PASSED" };
fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
event("complete", { status: summary.status, assertions, cliCalls: count, qualification: summary.qualification });
