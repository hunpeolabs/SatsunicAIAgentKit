import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import test from "node:test";
import { verificationPlan, assertJobResults, changedFiles } from "../scripts/ci/plan.mjs";
import { releaseIntent, compareStableVersions, assertVersionUnpublished } from "../scripts/ci/release-intent.mjs";
import { assertWorkflowContract } from "../scripts/ci/workflow-contract.mjs";
import { runSmokeCommand, SMOKE_COMMAND_TIMEOUT_MS, NPM_UPDATE_SUITE_TIMEOUT_MS } from "../scripts/harness/smoke-command.mjs";
import { CI_VERIFICATION_TIMEOUT_MS, CI_HANDOFF_WRAPPER_TIMEOUT_MS, CI_PLATFORM_FULL_TIMEOUT_MINUTES, CI_PLATFORM_FOCUSED_TIMEOUT_MINUTES, assertCiVerificationBudget } from "../scripts/ci/verification-budget.mjs";

const source = path.resolve(import.meta.dirname, "..");
function temporary(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-ci-contract-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test("work checks retain canonical validation and broaden platform or unknown changes", () => {
  const docs = verificationPlan({ tier: "work", files: ["README.md", "docs/installation.md"] });
  assert.deepEqual(docs.linux, [24]); assert.equal(docs.runtime, false); assert.equal(docs.full, false);
  const code = verificationPlan({ tier: "work", files: ["src/cli.mjs"] });
  assert.deepEqual(code.linux, [24]); assert.deepEqual(code.platforms, [24]); assert.equal(code.runtime, true); assert.equal(code.references, true);
  assert.equal(verificationPlan({ tier: "work", files: ["src/scm/svn.mjs"] }).svn, true);
  for (const files of [null, ["unrecognized.cfg"], ["package-lock.json"], [".ai/verification.json"], ["scripts/ci/plan.mjs"], [".github/workflows/ci.yml"]]) {
    const plan = verificationPlan({ tier: "work", files });
    assert.equal(plan.tier, "release"); assert.deepEqual(plan.linux, [20, 22, 24]); assert.deepEqual(plan.platforms, [20, 22, 24]);
    assert.ok(Object.values(plan.expected).every(result => result === "success"));
  }
  assert.throws(() => verificationPlan({ tier: "typo", files: [] }), /Unknown/);
  const integration = verificationPlan({ tier: "integration", files: ["README.md"] });
  assert.deepEqual(integration.linux, [20, 22, 24]); assert.equal(integration.full, false); assert.equal(integration.svn, true);
});

test("required gate rejects missing, failed, cancelled and unexpected skipped checks", () => {
  for (const tier of ["work", "integration", "release"]) {
    const { expected } = verificationPlan({ tier, files: ["README.md"] });
    const needs = { plan: { result: "success" }, ...Object.fromEntries(Object.entries(expected).map(([id, result]) => [id, { result }])) };
    assert.doesNotThrow(() => assertJobResults(expected, needs));
    for (const id of Object.keys(needs)) {
      for (const result of ["failure", "cancelled", "skipped"]) {
        if (needs[id].result === result) continue;
        assert.throws(() => assertJobResults(expected, { ...needs, [id]: { result } }));
      }
      const missing = { ...needs }; delete missing[id]; assert.throws(() => assertJobResults(expected, missing));
    }
    assert.throws(() => assertJobResults({}, needs));
    assert.throws(() => assertJobResults(expected, { ...needs, hidden: { result: "success" } }));
  }
});

test("change selection uses actual Git trees and fails closed when history is unavailable", t => {
  const root = temporary(t), git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q"); fs.writeFileSync(path.join(root, "README.md"), "base"); git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--no-gpg-sign", "-qm", "base");
  const base = git("rev-parse", "HEAD");
  fs.mkdirSync(path.join(root, "src")); fs.writeFileSync(path.join(root, "src/cli.mjs"), "// changed"); git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--no-gpg-sign", "-qm", "candidate");
  assert.deepEqual(changedFiles(root, base), ["src/cli.mjs"]);
  assert.equal(changedFiles(root, "not-a-sha"), null); assert.equal(changedFiles(root, "0".repeat(40)), null);
});

const intent = (patch = {}) => releaseIntent({ eventName: "push", ref: "refs/heads/main", before: { name: "@example/kit", version: "2.1.0" }, current: { name: "@example/kit", version: "2.2.0" }, changelog: "# Changelog\n\n## 2.2.0\n\nChanges.", ...patch });
test("only an intentional main version increase can request publication", () => {
  assert.equal(intent().publish, true);
  assert.equal(intent({ current: { name: "@example/kit", version: "2.1.0" } }).publish, false);
  for (const patch of [{ eventName: "pull_request" }, { eventName: "workflow_dispatch" }, { ref: "refs/heads/dev" }, { ref: "refs/tags/v2.2.0" }, { before: null }, { changelog: "## 2.2.01" }, { current: { name: "wrong", version: "2.2.0" } }, { current: { name: "@example/kit", version: "2.0.0" } }, { current: { name: "@example/kit", version: "2.2.0-rc.1" } }]) assert.throws(() => intent(patch));
  assert.equal(compareStableVersions("2.10.0", "2.9.0"), 1); assert.equal(compareStableVersions("3.0.0", "2.99.99"), 1);
  assert.throws(() => compareStableVersions("02.1.0", "2.1.0"));
});

test("release preflight never treats a registry outage or existing version as a new upload", async () => {
  const candidate = { name: "@example/kit", version: "2.2.0" };
  await assertVersionUnpublished(candidate, async () => ({ status: 404 }));
  await assert.rejects(assertVersionUnpublished(candidate, async () => ({ status: 200, ok: true })), /retained artifact/);
  for (const status of [401, 403, 429, 500]) await assert.rejects(assertVersionUnpublished(candidate, async () => ({ status })), /registry returned/);
  await assert.rejects(assertVersionUnpublished(candidate, async () => { throw Error("network failure"); }), /network failure/);
});

test("automatic event ownership has no push/PR, tag/release, or reusable-workflow duplication", () => {
  assertWorkflowContract(source);
  const ci = fs.readFileSync(path.join(source, ".github/workflows/ci.yml"), "utf8");
  const release = fs.readFileSync(path.join(source, ".github/workflows/npm-publish.yml"), "utf8");
  const on = text => text.split("\non:\n")[1].split("\npermissions:")[0];
  const owns = (text, event, branch) => {
    const block = (`\n${on(text)}`).split(`\n  ${event}:`)[1];
    if (block === undefined) return false;
    const scope = block.split(/\n  [a-z_]+:/)[0];
    const branches = scope.match(/branches: \[([^\]]+)\]/)?.[1].split(/,\s*/);
    return !branches || branches.includes(branch);
  };
  for (const [event, branch, count] of [["push", "feature", 0], ["push", "dev", 0], ["push", "main", 1], ["push", "v2.2.0", 0], ["pull_request", "dev", 1], ["pull_request", "main", 1], ["merge_group", "main", 1], ["release", "main", 0], ["workflow_run", "main", 0]]) {
    assert.equal([ci, release].filter(text => owns(text, event, branch)).length, count, `${event}/${branch}`);
  }
  assert.doesNotMatch(ci, /edited|metadata-gate/);
  assert.doesNotMatch(ci, /ready_for_review|labeled|unlabeled/);
});

test("workflow contract rejects duplicate triggers, weakened gates and artifact substitution", t => {
  const root = temporary(t); fs.cpSync(path.join(source, ".github/workflows"), path.join(root, ".github/workflows"), { recursive: true });
  const mutations = [
    ["ci.yml", "  merge_group:", "  push:\n    branches: [main]\n  merge_group:"],
    ["verify.yml", "  workflow_call:", "  push:\n  workflow_call:"],
    ["svn.yml", "  workflow_call:", "  pull_request:\n  workflow_call:"],
    ["ci.yml", "cancel-in-progress: true", "cancel-in-progress: false"],
    ["ci.yml", "types: [opened, synchronize, reopened]", "types: [opened, synchronize, reopened, edited]"],
    ["ci.yml", "'work-suite' || 'required-suite'", "'required-suite' || 'required-suite'"],
    ["ci.yml", "'manual-suite'", "'required-suite'"],
    ["ci.yml", 'test "$PASSED" = true', 'echo skipped'],
    ["verify.yml", "node scripts/ci/plan.mjs gate", "echo passed"],
    ["verify.yml", "Baseline verification script changed", "Baseline guard disabled"],
    ["npm-publish.yml", "queue: max", "queue: single"],
    ["npm-publish.yml", "needs: [intent, verify, required-suite]", "needs: [intent, verify]"],
    ["npm-publish.yml", "artifact-ids: ${{ needs.verify.outputs.artifact-id }}", "name: arbitrary-artifact"],
    ["npm-publish.yml", "node scripts/verify-published-package.mjs", "echo passed"]
  ];
  for (const [name, before, after] of mutations) {
    const file = path.join(root, ".github/workflows", name), original = fs.readFileSync(file, "utf8");
    assert.ok(original.includes(before), before); fs.writeFileSync(file, original.replace(before, after));
    assert.throws(() => assertWorkflowContract(root), `${name}: ${before}`); fs.writeFileSync(file, original);
  }
});

test("CI aggregate budget stays bounded inside its exact validate job and handoff wrapper", t => {
  const root = temporary(t); fs.cpSync(path.join(source, ".github/workflows"), path.join(root, ".github/workflows"), { recursive: true });
  const file = path.join(root, ".github/workflows/verify.yml"), original = fs.readFileSync(file, "utf8");
  const validate = original.split("\n  validate:\n")[1].split("\n  platform:\n")[0];
  assert.doesNotThrow(() => assertWorkflowContract(root));
  assert.deepEqual(assertCiVerificationBudget(), { aggregate_timeout_ms: 2400000, outer_timeout_ms: 2700000 });
  for (const timeout of [null, 30, 40, 60]) {
    const changed = validate.replace(/^    timeout-minutes: [0-9]+/m, timeout == null ? "" : `    timeout-minutes: ${timeout}`);
    fs.writeFileSync(file, original.replace(validate, changed));
    assert.throws(() => assertWorkflowContract(root), `validate timeout ${timeout} cannot borrow another job's timeout`);
  }
  for (const outerTimeoutMs of [0, CI_VERIFICATION_TIMEOUT_MS - 1, CI_VERIFICATION_TIMEOUT_MS, Infinity]) assert.throws(() => assertCiVerificationBudget({ outerTimeoutMs }), /budget|outlive/);
  const driver = fs.readFileSync(path.join(source, "scripts/ci-verification.mjs"), "utf8"), harness = fs.readFileSync(path.join(source, "scripts/harness-matrix.mjs"), "utf8");
  assert.match(driver, /deadline: Date\.now\(\) \+ CI_VERIFICATION_TIMEOUT_MS/);
  assert.match(driver, /verification_budget: assertCiVerificationBudget\(\)/);
  assert.match(harness, /"handoff", \{\}, CI_HANDOFF_WRAPPER_TIMEOUT_MS\)/);
  assert.match(harness, /timeout = 30 \* 60 \* 1000/);
  assert.ok(CI_HANDOFF_WRAPPER_TIMEOUT_MS > CI_VERIFICATION_TIMEOUT_MS);
});

test("platform outer budgets remain exact inside their own job and retain focused coverage", t => {
  const root = temporary(t); fs.cpSync(path.join(source, ".github/workflows"), path.join(root, ".github/workflows"), { recursive: true });
  const file = path.join(root, ".github/workflows/verify.yml"), original = fs.readFileSync(file, "utf8");
  const platform = original.split("\n  platform:\n")[1].split("\n  references:\n")[0];
  const timeout = "    timeout-minutes: ${{ needs.plan.outputs.full == 'true' && 90 || 25 }}";
  assert.equal(CI_PLATFORM_FULL_TIMEOUT_MINUTES, 90);
  assert.equal(CI_PLATFORM_FOCUSED_TIMEOUT_MINUTES, 25);
  assert.ok(platform.includes(timeout));
  assert.doesNotThrow(() => assertWorkflowContract(root));
  assert.match(original.split("\n  validate:\n")[1].split("\n  platform:\n")[0], /timeout-minutes: 45/);
  for (const replacement of ["", ...[[60, 25], [75, 25], [120, 25], [90, 20], [90, 30], [90, 60], [25, 90]].map(([full, focused]) => `    timeout-minutes: \${{ needs.plan.outputs.full == 'true' && ${full} || ${focused} }}`)]) {
    fs.writeFileSync(file, original.replace(platform, platform.replace(timeout, replacement)));
    assert.throws(() => assertWorkflowContract(root), /platform job must retain its exact full and focused outer budgets/, `platform timeout ${replacement || "missing"} cannot borrow the validate job's budget`);
  }
});

test("native platform capacity is logged with builtins before packed smoke and the unchanged full suite", () => {
  const verify = fs.readFileSync(path.join(source, ".github/workflows/verify.yml"), "utf8");
  const platform = verify.split("\n  platform:\n")[1].split("\n  references:\n")[0];
  const inline = platform.match(/^        run: node -e "(.+)"$/m)?.[1];
  assert.ok(inline, "platform diagnostics use an inline builtin command without another copied dependency");
  const command = spawnSync(process.execPath, ["-e", inline], { encoding: "utf8", timeout: 5000 });
  assert.equal(command.status, 0, command.stderr);
  const environment = JSON.parse(command.stdout);
  assert.deepEqual(environment, { event: "platform_execution_environment", node: process.version, uv: process.versions.uv, platform: os.platform(), release: os.release(), architecture: os.arch(), available_parallelism: os.availableParallelism(), logical_cpus: os.cpus().length });
  assert.ok(platform.indexOf("Record native platform execution environment") < platform.indexOf("run: npm run smoke:packed"));
  assert.ok(platform.indexOf("run: npm run smoke:packed") < platform.indexOf("run: npm test"));
  assert.match(platform, /node-version: \$\{\{ fromJSON\(needs.plan.outputs.platforms\) \}\}/);
  assert.match(platform, /os: \[macos-latest, windows-2022\]/);
  assert.match(platform, /if: needs.plan.outputs.full == 'true'\n        run: npm test/);
  assert.doesNotMatch(platform, /--test-concurrency|--test-shard|continue-on-error/);
});

test("native lifecycle preflight cannot lose families, full-only gating or its own platform ordering", t => {
  const root = temporary(t); fs.cpSync(path.join(source, ".github/workflows"), path.join(root, ".github/workflows"), { recursive: true });
  const file = path.join(root, ".github/workflows/verify.yml"), original = fs.readFileSync(file, "utf8");
  const platform = original.split("\n  platform:\n")[1].split("\n  references:\n")[0];
  const preflight = platform.match(/      - name: Native lifecycle preflight\n[\s\S]*?(?=\n      - |$)/)?.[0];
  assert.ok(preflight); assert.doesNotThrow(() => assertWorkflowContract(root));
  const moved = platform.replace(preflight + "\n", "").replace("        run: npm run smoke:packed", "        run: npm run smoke:packed\n" + preflight);
  const borrowed = original.replace(platform, platform.replace(preflight + "\n", "")).replace("      - name: Run every canonical handoff check once on this runtime", preflight + "\n      - name: Run every canonical handoff check once on this runtime");
  const mutations = [
    ["removed", original.replace(preflight + "\n", "")],
    ["wrong file", original.replace(preflight, preflight.replace("test/workflow-integration-review.test.mjs", "test/ci-workflow.test.mjs"))],
    ...["fixture process cleanup|", "|bridge filesystem aliases admit", "|coordination CLI compatibility"].map(family => ["omitted " + family, original.replace(preflight, preflight.replace(family, ""))]),
    ["wrong condition", original.replace(preflight, preflight.replace("full == 'true'", "full != 'true'"))],
    ["missing condition", original.replace(preflight, preflight.replace("        if: needs.plan.outputs.full == 'true'\n", ""))],
    ...["", "        timeout-minutes: 4", "        timeout-minutes: 6"].map(timeout => ["wrong timeout " + timeout, original.replace(preflight, preflight.replace("        timeout-minutes: 5", timeout))]),
    ["after smoke", original.replace(platform, moved)],
    ["borrowed from validate", borrowed],
    ["ignored failure", original.replace(preflight, preflight + "\n        continue-on-error: true")],
    ["retried command", original.replace(preflight, preflight.replace("run: node --test", "run: node --test || node --test"))],
    ["forced exit", original.replace(preflight, preflight.replace("node --test ", "node --test --test-force-exit "))],
    ["filtered full suite", original.replace("        run: npm test\n", "        run: npm test -- --test-name-pattern=fixture\n")]
  ];
  for (const [name, changed] of mutations) {
    assert.notEqual(changed, original, name); fs.writeFileSync(file, changed);
    assert.throws(() => assertWorkflowContract(root), error => { assert.equal(error.name, "AssertionError", name); return true; }, name);
  }
});

test("native lifecycle preflight selects real test names in all three families", () => {
  const verify = fs.readFileSync(path.join(source, ".github/workflows/verify.yml"), "utf8"), platform = verify.split("\n  platform:\n")[1].split("\n  references:\n")[0];
  const command = platform.match(/^        run: node --test --test-name-pattern='([^']+)' (test\/workflow-integration-review\.test\.mjs)$/m);
  assert.ok(command, "the quoted pattern remains one literal argument in Bash and PowerShell");
  const families = command[1].split("|");
  assert.deepEqual(families, ["fixture process cleanup", "bridge filesystem aliases admit", "coordination CLI compatibility"]);
  const actual = fs.readFileSync(path.join(source, command[2]), "utf8");
  const names = [...actual.matchAll(/\btest\(\s*(['"])([^'"\n]+)\1/g)].map(match => match[2]);
  for (const family of families) assert.ok(names.some(name => new RegExp(family).test(name)), `preflight must select a real ${family} test`);
  assert.ok(names.some(name => !new RegExp(command[1]).test(name)), "preflight selection remains distinct from full test discovery");
});

test("packed-smoke module import accepts paths with spaces and URL metacharacters", t => {
  const root = temporary(t), file = path.join(root, "quality # percent %.mjs"); fs.writeFileSync(file, "export const value = 42;");
  // Execute the same file-URL conversion in a real subprocess. The Windows CI
  // smoke executes this path on Windows too, without invoking a shell.
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", 'import {pathToFileURL} from "node:url"; const module = await import(pathToFileURL(process.argv[1]).href); console.log(module.value)', file], { encoding: "utf8" });
  assert.equal(child.status, 0, child.stderr); assert.equal(child.stdout.trim(), "42");
  const smoke = fs.readFileSync(path.join(source, "scripts/smoke-packed.mjs"), "utf8");
  assert.match(smoke, /JSON.stringify\(pathToFileURL\(qualityModule\).href\)/); assert.match(smoke, /runSmokeCommand\(command, args/); assert.doesNotMatch(smoke, /shell: true|shell: process.platform/);
});

test("packed smoke distinguishes suite budgets and reports actual subprocess failures", () => {
  assert.ok(NPM_UPDATE_SUITE_TIMEOUT_MS > 240000, "The suite must outlive one of its own command budgets");
  assert.ok(NPM_UPDATE_SUITE_TIMEOUT_MS > SMOKE_COMMAND_TIMEOUT_MS);
  const smoke = fs.readFileSync(path.join(source, "scripts/smoke-packed.mjs"), "utf8");
  assert.match(smoke, /scripts\/smoke-npm-update.mjs"\)\], workspace, \{ timeout: NPM_UPDATE_SUITE_TIMEOUT_MS \}/);
  assert.throws(() => runSmokeCommand(process.execPath, ["-e", "setInterval(() => {}, 1000)"], source, { timeout: 100 }), /"error":"ETIMEDOUT"/);
  assert.throws(() => runSmokeCommand(process.execPath, ["-e", 'console.log("progress-before-failure"); console.error("assertion-detail"); process.exit(7)'], source), error => {
    assert.match(error.message, /"status":7/);
    assert.match(error.message, /progress-before-failure/);
    assert.match(error.message, /assertion-detail/);
    return true;
  });
  assert.equal(runSmokeCommand(process.execPath, ["-e", 'console.log("expected-negative-case"); process.exit(7)'], source, { expectedStatus: 7 }).stdout.trim(), "expected-negative-case");
  assert.throws(() => runSmokeCommand("aak-missing-command-fixture", [], source), /ENOENT/);
  for (const timeout of [0, -1, NaN, Infinity]) assert.throws(() => runSmokeCommand(process.execPath, [], source, { timeout }), /positive finite/);
});

test("Node test partitions bound concurrent files, execute every discovered file once and preserve assertion failures", t => {
  const root = temporary(t), log = path.join(root, "executed.jsonl");
  const files = ["one.test.mjs", "test/two.test.mjs", "test/nested/three.test.mjs", "src/four.test.mjs", "scripts/five.test.mjs", "six.test.mjs", "test/seven.test.mjs", "src/eight.test.mjs", "scripts/nine.test.mjs"];
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), `import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';const log=${JSON.stringify(log)},file=${JSON.stringify(file)},part=process.env.AAK_TEST_PART;const record=phase=>fs.appendFileSync(log,JSON.stringify({file,part,phase})+'\\n');test(file,async()=>{record('start');try{const deadline=Date.now()+5000;while(fs.readFileSync(log,'utf8').trim().split('\\n').map(JSON.parse).filter(event=>event.part===part&&event.phase==='start').length<2){assert.ok(Date.now()<deadline,'two scheduled test files must overlap');await new Promise(resolve=>setTimeout(resolve,10));}assert.equal(2+3,5);}finally{record('end');}});\n`);
  }
  const env = { ...process.env }; delete env.NODE_TEST_CONTEXT; // Start an independent discovery run, not an IPC child of this test file.
  const run = part => spawnSync(process.execPath, ["--test", "--test-concurrency=2", `--test-shard=${part}/4`], { cwd: root, env: { ...env, AAK_TEST_PART: String(part) }, encoding: "utf8", timeout: 10000 });
  const read = () => fs.readFileSync(log, "utf8").trim().split("\n").map(line => JSON.parse(line));
  const first = run(1); assert.equal(first.status, 0, first.stderr + first.stdout);
  const firstFiles = read().filter(event => event.phase === "start"); assert.ok(firstFiles.length > 0 && firstFiles.length < files.length);
  for (const part of [2, 3, 4]) { const next = run(part); assert.equal(next.status, 0, next.stderr + next.stdout); }
  const events = read(), all = events.filter(event => event.phase === "start").map(event => event.file);
  assert.equal(all.length, files.length); assert.equal(new Set(all).size, files.length);
  assert.deepEqual([...all].sort(), [...files].sort());
  for (const part of ["1", "2", "3", "4"]) {
    let active = 0, maximum = 0;
    for (const event of events.filter(event => event.part === part)) { active += event.phase === "start" ? 1 : -1; maximum = Math.max(maximum, active); }
    assert.equal(active, 0); assert.equal(maximum, 2, "the real scheduler overlaps files without exceeding its fixed limit");
  }
  fs.writeFileSync(path.join(root, files[0]), "import test from 'node:test';import assert from 'node:assert/strict';test('required negative assertion',()=>assert.fail('preserved partition failure'));\n");
  const negative = [1, 2, 3, 4].map(run);
  assert.equal(negative.filter(result => result.status !== 0).length, 1, "a failure in either required partition remains a failed command");
  assert.match(negative.map(result => result.stdout + result.stderr).join("\n"), /preserved partition failure/);
});
