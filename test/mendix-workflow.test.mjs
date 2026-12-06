import { execFileSync } from "node:child_process";
import { createTask } from "../src/governed-runtime.mjs";
import { installVerificationPolicy, runVerification, verificationDecision, assertVerifiedCompletion, parseVerificationResult, validateVerificationPolicy } from "../src/verification.mjs";
import { deliveryInput } from "../src/delivery-evidence.mjs";
import { stopHookOutput } from "../src/chat-hooks.mjs";
import { revision } from "../src/mendix/project.mjs";
import { assessMendixQuality } from "../src/mendix/quality-gates.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createBridge, TOOLS, serveBridge } from "../src/mendix/bridge.mjs";
import { createReadCache, textWindow } from "../src/mendix/read-context.mjs";
import { hash, STATE, projectFiles } from "../src/mendix/project.mjs";
import { doctor, localEndpoint, diagnose, knownIssues } from "../src/mendix/diagnostics.mjs";
import { validateContract, capturePreservation, verifyIntent } from "../src/mendix/intent.mjs";
import { previewChange, applyChange } from "../src/mendix/changes.mjs";
import { TOOLCHAIN, writeQualificationTarget } from "../src/mendix/tools.mjs";
import { PassThrough } from "node:stream";
function fixture(t, overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-mendix-workflow-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "App.mpr"), "original");
  fs.writeFileSync(path.join(root, "mxcli"), "fixture executable");
  fs.mkdirSync(path.dirname(path.join(root, STATE)), { recursive: true });
  const state = { schema: 1, project: "App.mpr", identity: { version: "11.13.0", format: 1 }, readReady: true, writeReady: false, backend: "file", validator: { status: "PASSED", writeReady: true }, mxcli: { path: path.join(root, "mxcli"), version: "v0.35.0", sha256: hash("fixture executable"), platform: process.platform, arch: process.arch } };
  fs.writeFileSync(path.join(root, STATE), JSON.stringify(state));
  const calls = [], rows = Array.from({ length: 75 }, (_, i) => ({ qualifiedName: `App.F${i}`, objectType: "MICROFLOW", extra: "unused" }));
  const execute = async (command, args) => {
    calls.push(args); let stdout = "";
    if (args.includes("STATUS")) stdout = "Version: 11.13.0\nFormat: v1";
    else if (args.includes("show") || args.includes("search")) stdout = JSON.stringify(rows);
    else if (args.includes("describe")) stdout = `microflow ${args.at(-1)}\nCALL MICROFLOW App.Child;\n` + "body data\n".repeat(500);
    else if (args.includes("impact")) stdout = "App.Caller\n".repeat(300);
    else stdout = "passed";
    return { code: 0, stdout, stderr: args.includes("search") ? "catalog warning" : "" };
  };
  const deps = { verifyTool() {}, execute, ...overrides };
  return { root, state, calls, rows, deps, call: createBridge(root, deps) };
}
test("Mendix search returns all pages, projection, totals and warnings", async t => {
  const { call, rows, calls } = fixture(t); const found = [];
  let offset = 0, revision;
  do { const page = await call("mendix_search", { query: "F", offset, limit: 20, fields: ["qualifiedName"], ...(revision ? { revision } : {}) }); revision = page.revision; found.push(...page.matches); assert.equal(page.total, 75); assert.equal(page.warnings, "catalog warning"); offset = page.nextOffset; } while (offset !== null);
  assert.deepEqual(found, rows.map(({ qualifiedName }) => ({ qualifiedName })));
  assert.equal(calls.filter(a => a.includes("search")).length, 1);
  assert.equal(calls.filter(a => a.includes("STATUS")).length, 1);
});
test("Mendix read references reconstruct the full output without reexecution", async t => {
  const { call, calls } = fixture(t); const original = await call("mendix_describe", { type: "microflow", name: "App.Total" });
  const first = await call("mendix_describe", { type: "microflow", name: "App.Total", maxChars: 256 });
  let text = first.mdl, offset = first.nextOffset;
  while (offset !== null) { const page = await call("mendix_read_result", { resultRef: first.resultRef, revision: first.revision, offset, maxChars: 256 }); text += page.text; offset = page.nextOffset; }
  assert.equal(text, original.mdl); assert.equal(calls.filter(a => a.includes("describe")).length, 1);
});
test("Mendix cache invalidates on model and installation changes", async t => {
  const { call, root, state, calls } = fixture(t);
  const old = await call("mendix_list", { type: "modules" });
  fs.appendFileSync(path.join(root, "App.mpr"), "edit");
  await assert.rejects(call("mendix_list", { type: "modules", revision: old.revision }), /revision changed/);
  await assert.rejects(call("mendix_read_result", { resultRef: old.resultRef, revision: old.revision }), /revision changed/);
  const fresh = await call("mendix_list", { type: "modules" });
  await assert.rejects(call("mendix_read_result", { resultRef: old.resultRef, revision: fresh.revision }), /expired/);
  state.validator.status = "UNAVAILABLE"; fs.writeFileSync(path.join(root, STATE), JSON.stringify(state));
  assert.equal((await call("mendix_status")).validator, "UNAVAILABLE");
  assert.equal(calls.filter(a => a.includes("STATUS")).length, 3);
});
test("Mendix task context is bounded, versioned and explicit about incomplete coverage", async t => {
  const { call } = fixture(t);
  const result = await call("mendix_context", { type: "microflow", name: "App.Total", maxChars: 2000, maxRelated: 1 });
  assert.ok(result.documents.reduce((n, d) => n + d.text.length, 0) <= 2000);
  assert.ok(result.documents.some(d => d.hasMore));
  assert.ok(result.documents.some(d => d.name === "App.Child"));
  assert.equal(result.coverage.absenceProvesUnused, false);
  assert.equal(result.verification.behavior, "NOT_RUN");
  assert.match(result.guidance.join(" "), /11.13.0/);
  const warm = await call("mendix_context", { type: "microflow", name: "App.Total", maxChars: 2000, maxRelated: 1 });
  assert.equal(warm.metrics.subprocesses, 0);
});
test("Mendix validation is never cached", async t => {
  const { call, calls } = fixture(t);
  await call("mendix_validate"); await call("mendix_validate");
  assert.equal(calls.filter(a => a.includes("check")).length, 2);
});
test("Mendix concurrent edits and cancelled cache reads do not report success", async t => {
  const f = fixture(t); const old = f.deps.execute;
  f.deps.execute = async (c, a) => { const r = await old(c, a); if (a.includes("describe")) fs.appendFileSync(path.join(f.root, "App.mpr"), "concurrent"); return r; };
  await assert.rejects(createBridge(f.root, f.deps)("mendix_describe", { type: "microflow", name: "App.F" }), /changed during the read/);
  await f.call("mendix_status");
  await assert.rejects(f.call("mendix_status", {}, AbortSignal.abort()), /cancelled/);
});
test("Mendix query schemas reject invalid arrays and command injection", async t => {
  const { call } = fixture(t);
  for (const args of [{ query: "F", fields: "name" }, { query: "F", limit: 0 }, { query: "F", fields: [1] }]) await assert.rejects(call("mendix_search", args));
  await assert.rejects(call("mendix_context", { name: "App.F;DROP MODULE X", type: "microflow" }), /identifier/);
  await assert.rejects(call("mendix_doctor", { checkModel: "yes" }), /boolean/);
});
test("Mendix bounded cache evicts explicitly and preserves Unicode windows", () => {
  const cache = createReadCache({ maxEntries: 1, maxBytes: 100 }); cache.reset("rev");
  const first = cache.put("a", { text: "abc😀def" });
  const a = textWindow(first, { maxChars: 4 }); assert.equal(a.text, "abc");
  assert.equal(a.text + textWindow(first, { offset: a.nextOffset }).text, first.text);
  cache.put("b", { text: "next" }); assert.throws(() => cache.ref(first.ref), /expired/);
  assert.throws(() => cache.put("c", { text: "x".repeat(101) }), /budget/);
});
test("Mendix doctor diagnoses missing tools and never starts runtime or changes models", async t => {
  const { state } = fixture(t); const calls = [];
  const execute = async (c, a) => { calls.push([c, a]); return { code: c === "java" ? 1 : 0, stdout: "capabilities", stderr: c === "java" ? "missing Java" : "" }; };
  const result = await doctor(state, "App.mpr", { execute, endpoint: "http://localhost:7782/mcp" });
  assert.equal(result.checks[0].status, "FAILED"); assert.equal(result.native.status, "REACHABLE_UNBOUND"); assert.equal(result.native.writeReady, false);
  assert.equal(result.checks.find(c => c.name === "runtimeBehavior").status, "NOT_RUN");
  assert.ok(!calls.flat(2).some(a => ["exec", "run", "setup"].includes(a)));
  for (const url of ["https://example.com/mcp", "http://localhost.evil/mcp", "http://user:pass@localhost/mcp", "http://localhost/mcp?token=secret", "file:///tmp/mcp"]) assert.throws(() => localEndpoint(url));
  assert.equal(knownIssues("v0.36.0").length, 0);
  assert.equal(diagnose(new Error("Mendix tool timed out")).automaticRetry, false);
});

test("Mendix doctor metrics count uncached prerequisite probes", async t => {
  const { call, calls } = fixture(t);
  await call("mendix_status");
  const before = calls.length;
  const result = await call("mendix_doctor", { checkModel: true });
  assert.equal(result.metrics.subprocesses, 2);
  assert.equal(calls.length - before, 2);
  const repeated = await call("mendix_doctor", { checkModel: true });
  assert.equal(repeated.metrics.subprocesses, 2);
});
test("Mendix intent rejects ignored changes, collateral files and changed protected descriptions", async t => {
  const { root, state } = fixture(t), before = projectFiles(root, "App.mpr");
  const contract = { allowedPaths: ["App.mpr"], postconditions: [{ type: "microflow", name: "App.Total", contains: ["multiply"], excludes: ["add"] }], preserve: [{ type: "page", name: "App.Home" }] };
  validateContract(root, contract);
  let text = "original"; const execute = async (c, a) => ({ code: 0, stdout: a.at(-1) === "App.Home" ? text : "multiply", stderr: "" });
  const snapshots = await capturePreservation(state, "App.mpr", contract, execute);
  assert.equal((await verifyIntent(state, "App.mpr", contract, snapshots, before, before, execute)).status, "PASSED");
  text = "changed";
  await assert.rejects(verifyIntent(state, "App.mpr", contract, snapshots, before, before, execute), /preservation/);
  await assert.rejects(verifyIntent(state, "App.mpr", contract, [], before, new Map([...before, ["theme/file.scss", "changed"]]), execute), /outside intent scope/);
  await assert.rejects(verifyIntent(state, "App.mpr", contract, [], before, before, async () => ({ code: 0, stdout: "add", stderr: "" })), /postcondition/);
  for (const rel of ["../outside", "mprcontents/**", "./App.mpr"]) assert.throws(() => validateContract(root, { ...contract, allowedPaths: [rel] }));
});
test("Mendix intent is bound into the trusted preview and applied candidate", async t => {
  const { root, state } = fixture(t); state.writeReady = true;
  TOOLCHAIN.qualifiedWriteTargets.push(writeQualificationTarget(state)); t.after(() => TOOLCHAIN.qualifiedWriteTargets.pop());
  const context = { adapter: "codex", taskId: "TASK", sessionId: "SESSION" };
  const contract = { allowedPaths: ["App.mpr"], postconditions: [{ type: "microflow", name: "App.Total", contains: ["multiply"] }] };
  let trusted;
  const deps = { authorize() {}, assertEditorClosed: async () => {}, recordReceipt(r, receipt) { trusted = JSON.stringify(receipt); }, verifyReceipt(r, receipt) { assert.equal(JSON.stringify(receipt), trusted); }, claimReceipt() {}, perform(r, c, p, operation) { operation(); }, execute: async (c, a) => { if (a[0] === "exec") fs.writeFileSync(a[a.indexOf("-p") + 1], "fixed"); return { code: 0, stdout: "multiply", stderr: "" }; } };
  const preview = await previewChange(root, state, { script: "ALTER MICROFLOW App.Total;", context, contract }, deps);
  assert.equal(preview.intent.status, "PASSED"); assert.equal(fs.readFileSync(path.join(root, "App.mpr"), "utf8"), "original");
  const applied = await applyChange(root, state, { receipt: preview.receipt, context }, deps);
  assert.equal(applied.intent.status, "PASSED"); assert.equal(applied.behaviorTest, "NOT_RUN");
});
test("Mendix failed intent leaves source intact and creates no usable receipt", async t => {
  const { root, state } = fixture(t); state.writeReady = true;
  TOOLCHAIN.qualifiedWriteTargets.push(writeQualificationTarget(state)); t.after(() => TOOLCHAIN.qualifiedWriteTargets.pop());
  await assert.rejects(previewChange(root, state, { script: "CREATE MODULE X;", context: { adapter: "codex", taskId: "T", sessionId: "S" }, contract: { allowedPaths: ["App.mpr"], postconditions: [{ type: "microflow", name: "App.F", contains: ["expected"] }] } }, { authorize() {}, assertEditorClosed: async () => {}, recordReceipt() { assert.fail("cannot record failed candidate"); }, execute: async () => ({ code: 0, stdout: "ignored change", stderr: "" }) }), /postcondition/);
  assert.equal(fs.readFileSync(path.join(root, "App.mpr"), "utf8"), "original");
  assert.deepEqual(fs.readdirSync(path.join(root, ".ai-agent-kit/mendix/changes")), []);
});
test("Mendix MCP exposes structured recovery guidance without mutation retries", async t => {
  const { root, deps } = fixture(t); const input = new PassThrough(), output = new PassThrough(); let text = "";
  output.on("data", data => text += data); serveBridge(root, { ...deps, input, output });
  input.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }) + "\n");
  input.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "mendix_read_result", arguments: { resultRef: "missing", revision: "old" } } }) + "\n");
  await new Promise(resolve => setTimeout(resolve, 50)); input.destroy(); output.destroy();
  const result = JSON.parse(text.trim().split("\n").at(-1)).result;
  assert.equal(result.isError, true); assert.equal(JSON.parse(result.content[0].text).code, "STALE_STATE");
  assert.equal(TOOLS.find(t => t.name === "mendix_preview").annotations.readOnlyHint, false);
});

test("Mendix conditional reads avoid resending content only for the same revision", async t => {
  const { call, root } = fixture(t);
  const first = await call("mendix_describe", { name: "App.F", type: "microflow" });
  const same = await call("mendix_describe", { name: "App.F", type: "microflow", ifResultRef: first.resultRef });
  assert.equal(same.unchanged, true); assert.equal(same.mdl, undefined);
  fs.appendFileSync(path.join(root, "App.mpr"), "edited");
  const changed = await call("mendix_describe", { name: "App.F", type: "microflow", ifResultRef: first.resultRef });
  assert.equal(changed.unchanged, undefined); assert.ok(changed.mdl);
});

test("Mendix large results remain retrievable beyond 100k characters and warnings retain a full reference", async t => {
  const f = fixture(t), prior = f.deps.execute;
  f.deps.execute = async (c, a) => a.includes("describe") ? { code: 0, stdout: "x".repeat(150000) + "END", stderr: "warning".repeat(1000) } : prior(c, a);
  const call = createBridge(f.root, f.deps);
  const first = await call("mendix_describe", { name: "App.F", type: "microflow", maxChars: 256 });
  assert.ok(first.warnings.length <= 2000); assert.ok(first.warningsRef);
  const tail = await call("mendix_read_result", { resultRef: first.resultRef, revision: first.revision, offset: 149999 });
  assert.equal(tail.text, "xEND");
  const warning = await call("mendix_read_result", { resultRef: first.warningsRef, revision: first.revision });
  assert.equal(warning.text, "warning".repeat(1000));
});

test("Mendix recovery diagnosis takes priority over the underlying stale state", () => {
  assert.equal(diagnose(new Error("Mendix change needs recovery: Concurrent model edit detected")).code, "RECOVERY_REQUIRED");
});
test("Mendix status does not advertise forged readiness without qualification", async t => {
  const { call, root, state } = fixture(t); state.writeReady = true;
  fs.writeFileSync(path.join(root, STATE), JSON.stringify(state));
  assert.equal((await call("mendix_status")).writeReady, false);
});


// Synthetic model bytes and executable adapters exercise the completion protocol,
// not Studio Pro, a real runtime or LLM performance.
function qualityFixture(t, { legacy = false, ignored = false, roles = ["model", "behavior"], mutate = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-mendix-quality-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (file, value) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), value); };
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q"); git("config", "user.name", "Quality fixture"); git("config", "user.email", "quality@example.invalid");
  put(".gitignore", `.ai-agent-kit/\n${ignored ? "App.mpr\n" : ""}`);
  put("App.mpr", "2"); put("docs/readme.md", "guide");
  put("scripts/quality.mjs", `import fs from "node:fs";
const role = process.env.AAK_MENDIX_ROLE;
const ok = role === "model" || Number(fs.readFileSync("App.mpr", "utf8")) * 3 === 6;
console.log(JSON.stringify({schema_version:1,status:ok?"PASSED":"FAILED",candidate_hash:process.env.AAK_CANDIDATE_HASH,project:process.env.AAK_MENDIX_PROJECT,model_revision:process.env.AAK_MENDIX_MODEL_REVISION,role,environment:{kind:role==="model"?"model-validator":role==="ui"?"browser":"mendix-runtime",version:"synthetic-protocol-fixture"},cases:[{id:role==="model"?"model-consistency":role+"-regression",status:ok?"PASSED":"FAILED",assertions:1}]}));
`);
  if (mutate) fs.appendFileSync(path.join(root, "scripts/quality.mjs"), "\nfs.writeFileSync(\"App.mpr\", String(Date.now()));\n");
  const checks = legacy ? [{ id: "ordinary", kind: "test", required: true, commit: true, command: process.execPath, args: ["-e", "process.exit(0)"], parser: "exit", tool_version: process.version, timeout_ms: 2000 }] : roles.map(role => ({ id: `mendix-${role}`, kind: role === "model" ? "static" : "test", required: true, commit: role === "model", tier: role === "model" ? "fast" : "handoff", command: process.execPath, args: ["scripts/quality.mjs"], parser: "mendix", mendix_contract: { project: "App.mpr", role, scenarios: [role === "model" ? "model-consistency" : `${role}-regression`] }, tool_version: process.version, timeout_ms: 3000 }));
  const policy = { schema_version: 1, review_required: false, checks };
  put(".ai/verification.json", JSON.stringify(policy));
  git("add", "."); git("commit", "-qm", "synthetic baseline");
  createTask({ target: root, id: "QUALITY", goal: "Fix total for zero quantity", acceptanceCriteria: ["Keep result correct"], orchestrate: false });
  installVerificationPolicy({ target: root });
  return { root, put, policy };
}

test("Mendix quality blocks ordinary green receipts on a model change and Stop cannot claim completion", t => {
  const { root, put } = qualityFixture(t, { legacy: true }); put("App.mpr", "3");
  const result = runVerification({ target: root, id: "QUALITY" });
  assert.equal(result.checks[0].status, "PASSED"); assert.equal(result.status, "BLOCKED");
  assert.match(result.blockers.join(" "), /Mendix model check missing.*Mendix behavior check missing/);
  assert.throws(() => assertVerifiedCompletion({ target: root, id: "QUALITY" }), /Completion blocked/);
  assert.match(stopHookOutput(verificationDecision({ target: root, id: "QUALITY" })).systemMessage, /Verification remains BLOCKED/);
});

test("Mendix quality runs red to green, rejects fast completion and invalidates later model edits", t => {
  const { root, put } = qualityFixture(t);
  put("App.mpr", "3");
  const red = runVerification({ target: root, id: "QUALITY" }); assert.equal(red.status, "BLOCKED");
  assert.equal(red.checks.find(c => c.id === "mendix-model").status, "PASSED");
  assert.equal(red.checks.find(c => c.id === "mendix-behavior").status, "FAILED");
  put("App.mpr", "2 ");
  assert.equal(runVerification({ target: root, id: "QUALITY", tier: "fast" }).status, "PARTIAL");
  assert.equal(verificationDecision({ target: root, id: "QUALITY" }).status, "BLOCKED");
  const green = runVerification({ target: root, id: "QUALITY" }); assert.equal(green.status, "PASSED", JSON.stringify(green.blockers));
  assert.equal(assertVerifiedCompletion({ target: root, id: "QUALITY" }).status, "PASSED");
  assert.deepEqual(stopHookOutput(verificationDecision({ target: root, id: "QUALITY" })), {});
  put("mprcontents/changed.mxunit", "new saved model unit");
  assert.equal(verificationDecision({ target: root, id: "QUALITY" }).status, "BLOCKED");
});

test("Mendix quality hashes bound model bytes even when Git ignores them", t => {
  const { root, put } = qualityFixture(t, { ignored: true });
  assert.equal(runVerification({ target: root, id: "QUALITY" }).status, "PASSED");
  const before = deliveryInput(root, "QUALITY"); put("App.mpr", "3");
  assert.notEqual(deliveryInput(root, "QUALITY"), before);
  assert.equal(verificationDecision({ target: root, id: "QUALITY" }).status, "BLOCKED");
});

test("Mendix quality requires executed matching scenarios rather than a green JSON label", t => {
  const { root, policy } = qualityFixture(t);
  const check = policy.checks[1], candidate = deliveryInput(root, "QUALITY");
  const good = { schema_version: 1, status: "PASSED", candidate_hash: candidate, project: "App.mpr", role: "behavior", model_revision: revision(projectFiles(root, "App.mpr")), environment: { kind: "mendix-runtime", version: "synthetic" }, cases: [{ id: "behavior-regression", status: "PASSED", assertions: 1 }] };
  const parse = (value, status = 0) => parseVerificationResult(root, check, { status, stdout: JSON.stringify(value) }, candidate);
  assert.equal(parse(good).status, "PASSED");
  for (const patch of [{candidate_hash:"old"},{project:"Other.mpr"},{role:"model"},{model_revision:"old"},{environment:{kind:"fixture",version:"1"}},{cases:[]},{cases:[...good.cases,...good.cases]}]) assert.equal(parse({...good,...patch}).status, "TOOL_ERROR");
  for (const cases of [[{id:"other",status:"PASSED",assertions:1}],[{id:"behavior-regression",status:"PASSED",assertions:0}],[{id:"behavior-regression",status:"SKIPPED",assertions:0}],[...good.cases,{id:"extra",status:"FAILED",assertions:1}]]) assert.equal(parse({...good,cases}).status, "FAILED");
  assert.equal(parse(good, 1).status, "FAILED");
  assert.equal(parse({...good,status:"UNAVAILABLE"}).status, "UNAVAILABLE");
  assert.equal(parseVerificationResult(root, check, { status: 0, stdout: "done" }, candidate).status, "TOOL_ERROR");
});

test("Mendix quality policy cannot defer obligations or relabel exit-only checks", t => {
  const { policy } = qualityFixture(t);
  for (const patch of [{parser:"exit"},{required:false},{tier:"release"},{triggers:{paths:["*.mpr"]}},{mendix_contract:{project:"../Other.mpr",role:"behavior",scenarios:["test"]}},{mendix_contract:{project:"App.mpr",role:"behavior",scenarios:[]}}]) {
    const value = structuredClone(policy); Object.assign(value.checks[1],patch); assert.throws(() => validateVerificationPolicy(value));
  }
});

test("Mendix quality keeps extra security/UI scenarios mandatory and protects the adapter", t => {
  const { root, put } = qualityFixture(t, { roles: ["model", "behavior", "security", "ui"] });
  put("App.mpr", "2 ");
  const run = runVerification({ target: root, id: "QUALITY" }); assert.equal(run.status, "PASSED"); assert.equal(run.checks.length, 4);
  put("scripts/quality.mjs", "process.exit(0);");
  assert.equal(verificationDecision({ target: root, id: "QUALITY" }).status, "BLOCKED");
});

test("Mendix quality applies to authored sources and missing/ambiguous model binding fails closed", t => {
  const { root, put, policy } = qualityFixture(t);
  assert.equal(assessMendixQuality(root, policy, {changed_paths:["javasource/App/Action.java"],unknown:false}).status, "ENFORCED");
  assert.equal(assessMendixQuality(root, policy, {changed_paths:["docs/readme.md"],unknown:false}).status, "NOT_APPLICABLE");
  assert.equal(assessMendixQuality(root, { checks: [] }, {changed_paths:["javasource/App/Action.java"],unknown:false}).status, "ENFORCED");
  put("Other.mpr", "2");
  assert.deepEqual(assessMendixQuality(root, {checks:[]}, {changed_paths:["mprcontents/unit.mxunit"],unknown:false}).projects, ["App.mpr", "Other.mpr"]);
  fs.rmSync(path.join(root, "App.mpr"));
  assert.match(assessMendixQuality(root, policy, {changed_paths:["App.mpr"],unknown:false}).blockers.join(" "), /unavailable/);
});


test("Mendix quality rejects a test adapter that modifies the candidate during execution", t => {
  const { root } = qualityFixture(t, { mutate: true });
  const result = runVerification({ target: root, id: "QUALITY" });
  assert.equal(result.status, "BLOCKED");
  assert.ok(result.checks.every(check => check.status === "STALE"));
});
