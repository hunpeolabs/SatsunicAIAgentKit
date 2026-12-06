import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { assessNativeRun } from "../scripts/reference/chat-host-contract.mjs";
import { loadVerificationPolicy } from "../src/verification.mjs";

function observed(mode) {
  const rows = { help: [1, 0, 0, "NO_TASK"], pass: [1, 1, 1, "PASSED"], guards: [3, 1, 1, "PASSED"], journey: [4, 1, 1, "PASSED"], fail: [2, 1, 0, "BLOCKED"], review: [1, 1, 0, "BLOCKED"], quality: [1, 1, 0, "BLOCKED"] };
  const [requests, turns, completed, status] = rows[mode];
  return { mode, requests, turns, completed, sessions: 1, exitCode: 0, failure: null, forbidden: false,
    stops: Array.from({ length: mode === "fail" ? 2 : 1 }, () => ({ status })),
    verification: mode === "help" ? null : { status, checks: [{ id: "regression", status: mode === "fail" ? "FAILED" : "PASSED" }], blockers: mode === "review" ? ["Independent review missing"] : mode === "quality" ? ["Reuse/configuration: missing evidence"] : [] } };
}
test("native contracts require the exact scenario, one new session and observed check outcome", () => {
  for (const mode of ["help", "pass", "fail", "review", "guards", "journey", "quality"]) {
    const input = observed(mode);
    assert.equal(assessNativeRun(input).status, "PASSED", mode);
    for (const change of [{ exitCode: 1 }, { failure: "hook error" }, { forbidden: true }, { sessions: 0 }, { sessions: 2 }, { requests: input.requests + 1 }, { completed: input.completed + 1 }, { stops: [] }]) assert.equal(assessNativeRun({ ...input, ...change }).status, "FAILED", JSON.stringify({ mode, change }));
  }
  const failed = observed("fail"); failed.verification.checks[0].status = "PASSED";
  assert.equal(assessNativeRun(failed).status, "FAILED");
  const review = observed("review"); review.verification.blockers = ["Unrelated policy error"];
  assert.equal(assessNativeRun(review).status, "FAILED");
  assert.equal(assessNativeRun({ ...observed("pass"), verification: null }).status, "FAILED");
});
test("missing SessionStart is a setup blocker, never successful native coverage", () => {
  const result = assessNativeRun({ ...observed("guards"), sessions: 0, exitCode: 1, failure: "real host must dispatch SessionStart before requesting a model response" });
  assert.equal(result.status, "BLOCKED");
  assert.equal(result.reason_code, "SESSION_START_UNAVAILABLE");
  assert.match(result.next_action, /Do not bypass trust/);
});
const harness = path.resolve("scripts/reference/chat-hosts.mjs");
function prepared(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "aak-harness-contract-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const run = (mode, host = "codex") => spawnSync(process.execPath, [harness, "--host", host, "--mode", mode, "--prepare", "--fixture", base], { encoding: "utf8", timeout: 15000 });
  return { base, run };
}
test("reused lifecycle fixtures preserve policy and UI trust; review requires a separate fixture", t => {
  const { base, run } = prepared(t);
  const first = run("pass"); assert.equal(first.status, 0, first.stderr);
  const config = path.join(base, "host-config/config.toml");
  fs.appendFileSync(config, '\n# UI trust sentinel: must survive fixture preparation\n');
  const before = fs.readFileSync(config);
  const second = run("help"); assert.equal(second.status, 0, second.stderr);
  assert.equal(loadVerificationPolicy(path.join(base, "repo")).review_required, false);
  assert.deepEqual(fs.readFileSync(config), before);
  const third = run("pass"); assert.equal(third.status, 0, third.stderr);
  assert.equal(loadVerificationPolicy(path.join(base, "repo")).review_required, false);
  const policyBefore = fs.readFileSync(path.join(base, "repo/.ai/verification.json"));
  for (const [mode, host] of [["review", "codex"], ["journey", "codex"], ["pass", "claude"]]) {
    const rejected = run(mode, host); assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, /Fixture host\/source\/kind mismatch/);
  }
  assert.deepEqual(fs.readFileSync(path.join(base, "repo/.ai/verification.json")), policyBefore);
  const separate = prepared(t); const review = separate.run("review");
  assert.equal(review.status, 0, review.stderr);
  assert.equal(loadVerificationPolicy(path.join(separate.base, "repo")).review_required, true);
});
test("an arbitrary directory cannot be adopted as a destructive native fixture", t => {
  const { base, run } = prepared(t); const root = path.join(base, "repo");
  fs.mkdirSync(root); fs.writeFileSync(path.join(root, "app.txt"), "user work");
  const result = run("pass"); assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Unrecognized fixture/);
  assert.equal(fs.readFileSync(path.join(root, "app.txt"), "utf8"), "user work");
  assert.equal(fs.existsSync(path.join(root, ".ai")), false);
});
test("a nonempty directory without a fixture repo is rejected before touching its config", t => {
  const { base, run } = prepared(t);
  const config = path.join(base, "host-config"); fs.mkdirSync(config);
  const file = path.join(config, "config.toml"); fs.writeFileSync(file, "# existing user config\n");
  const result = run("pass"); assert.notEqual(result.status, 0);
  assert.match(result.stderr, /a new fixture requires an empty directory/);
  assert.equal(fs.readFileSync(file, "utf8"), "# existing user config\n");
  assert.equal(fs.existsSync(path.join(base, "repo")), false);
});

test("component journey fixtures cannot be reused as root journeys", t => {
  const { base, run } = prepared(t);
  const result = spawnSync(process.execPath, [harness, "--host", "codex", "--mode", "journey", "--component", "--prepare", "--fixture", base], { encoding: "utf8", timeout: 15000 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(fs.readFileSync(path.join(base, "native-fixture.json"))).kind, "journey-component");
  assert.equal(fs.readFileSync(path.join(base, "repo/worker/app.txt"), "utf8"), "fixed");
  assert.match(fs.readFileSync(path.join(base, "repo/check.mjs"), "utf8"), /worker\/app.mjs/);
  const wrong = run("journey"); assert.notEqual(wrong.status, 0); assert.match(wrong.stderr, /Fixture host\/source\/kind mismatch/);
});

test("quality native contract rejects unrelated blockers", () => {
  const input = observed("quality"); input.verification.blockers = ["Unrelated policy error"];
  assert.equal(assessNativeRun(input).status, "FAILED");
});
