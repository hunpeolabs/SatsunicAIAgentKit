import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync, spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import crypto from "node:crypto";
import test from "node:test";
import { syncChatChanges } from "../src/chat-sync.mjs";
import { prepareChatWorkspace } from "../src/chat-workspace.mjs";
import { createTask } from "../src/governed-runtime.mjs";
import { deliveryDigest } from "../src/delivery-evidence.mjs";
import { installVerificationPolicy } from "../src/verification.mjs";
import { controlEvents } from "../src/managed-control.mjs";

const git = (root, ...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const code = (a = 1, b = 2) => `export function first() { return ${a}; }\n${"\n".repeat(10)}export function second() { return ${b}; }\n`;
function fixture(t, maximum = 35, review = false, check = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "aak-chat-sync-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, "init", "-q"); git(root, "config", "user.name", "Sync fixture"); git(root, "config", "user.email", "sync@example.test");
  fs.writeFileSync(path.join(root, ".gitignore"), ".ai-agent-kit/\n.ai/\n");
  fs.writeFileSync(path.join(root, "app.mjs"), code());
  fs.writeFileSync(path.join(root, "check.mjs"), check.source ?? `import {first,second} from './app.mjs';if(first()+second()>=${maximum})process.exit(1);\n`);
  git(root, "add", "."); git(root, "commit", "-qm", "base");
  fs.mkdirSync(path.join(root, ".ai"));
  fs.writeFileSync(path.join(root, ".ai/verification.json"), JSON.stringify({ schema_version: 1, review_required: review, checks: [{ id: "combined-behavior", kind: "test", command: process.execPath, args: ["check.mjs"], parser: "exit", required: true, commit: true, timeout_ms: check.timeout_ms ?? 5000, tool_version: process.version }] }));
  installVerificationPolicy({ target: root });
  const left = prepareChatWorkspace({ target: root, id: "LEFT", sessionKey: deliveryDigest({ session: "left" }) });
  const right = prepareChatWorkspace({ target: root, id: "RIGHT", sessionKey: deliveryDigest({ session: "right" }) });
  createTask({ target: left.execution_root, id: "LEFT", goal: "Change the first function", acceptanceCriteria: ["first equals 10"], orchestrate: false });
  createTask({ target: right.execution_root, id: "RIGHT", goal: "Change the second function", acceptanceCriteria: ["second equals 20"], orchestrate: false });
  fs.writeFileSync(path.join(left.execution_root, "app.mjs"), code(10, 2));
  fs.writeFileSync(path.join(right.execution_root, "app.mjs"), code(1, 20));
  return { target: root, left, right };
}
function sourceState(options) {
  return { refs: git(options.target, "show-ref"), worktrees: [options.left, options.right].map(workspace => ({ head: git(workspace.execution_root, "rev-parse", "HEAD"), diff: git(workspace.execution_root, "diff", "--binary", "HEAD"), staged: git(workspace.execution_root, "diff", "--cached", "--binary"), file: fs.readFileSync(path.join(workspace.execution_root, "app.mjs"), "utf8") })) };
}
async function assertGroupExited(pid, probe = (value, signal) => process.kill(value, signal)) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try { probe(-pid, 0); }
    catch (error) {
      if (error.code === "ESRCH") return;
      // Darwin can report EPERM for an unreaped zombie-only group. It still
      // exists; wait for reaping without treating a permission error as gone.
      if (error.code !== "EPERM") throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.fail("The fixture process group did not exit within its bounded cleanup wait.");
}

test("owned group cleanup waits through transient EPERM and rejects persistent EPERM", { skip: process.platform === "win32" }, async () => {
  for (const persistent of [false, true]) {
    const worker = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { detached: true, stdio: "ignore" });
    await new Promise((resolve, reject) => { worker.once("spawn", resolve); worker.once("error", reject); });
    let groupGone = false, terminationSent = false, probes = 0, signals = 0, primaryError;
    const signalGroup = signal => {
      try { return process.kill(-worker.pid, signal); }
      catch (error) { if (error.code === "ESRCH") groupGone = true; throw error; }
    };
    try {
      signalGroup(0);
      if (!persistent) { signalGroup("SIGKILL"); terminationSent = true; signals++; }
      const observe = (pid, signal) => {
        assert.equal(pid, -worker.pid); assert.equal(signal, 0); probes++;
        if (persistent || probes === 1) throw Object.assign(new Error("Group still exists but is not signalable"), { code: "EPERM" });
        return signalGroup(signal);
      };
      if (persistent) {
        await assert.rejects(assertGroupExited(worker.pid, observe), /did not exit within its bounded cleanup wait/);
        process.kill(worker.pid, 0);
        assert.equal(probes, 100); assert.equal(signals, 0, "permission-denied observations never signal or classify a live group as gone");
      } else {
        await assertGroupExited(worker.pid, observe);
        assert.ok(probes >= 2); assert.equal(signals, 1, "a transient permission error never causes a second termination signal");
      }
    } catch (error) {
      primaryError = error;
      throw error;
    } finally {
      try {
        if (!groupGone && !terminationSent) try { signalGroup("SIGKILL"); } catch (error) { if (error.code !== "ESRCH") throw error; }
        if (!groupGone) await assertGroupExited(worker.pid, (_pid, signal) => signalGroup(signal));
      } catch (error) {
        if (primaryError) throw new AggregateError([primaryError, error], "Owned group assertion and cleanup both failed.");
        throw error;
      }
    }
  }
});

test("compatible same-file changes receive real combined checks in an owned detached preview", t => {
  const options = fixture(t, 35, true), before = sourceState(options);
  const result = syncChatChanges(options);
  assert.equal(result.status, "SYNCED", JSON.stringify(result.local_checks));
  assert.equal(result.local_checks.status, "PASSED");
  assert.equal(result.local_checks.checks[0].status, "PASSED");
  assert.equal(result.separate_merge_requests, true); assert.equal(result.human_required, false);
  assert.equal(git(result.preview_root, "branch", "--show-current"), "");
  assert.match(fs.readFileSync(path.join(result.preview_root, "app.mjs"), "utf8"), /return 10/);
  assert.match(fs.readFileSync(path.join(result.preview_root, "app.mjs"), "utf8"), /return 20/);
  assert.deepEqual(sourceState(options), before);
  assert.equal(result.delivery_verification.status, "BLOCKED", "external review is never inferred from local checks");
  assert.ok(result.delivery_verification.blockers.some(reason => reason.includes("Independent review")));
  const task = JSON.parse(fs.readFileSync(path.join(result.preview_root, `.ai-agent-kit/runtime/tasks/${result.verification_task_id}.json`), "utf8"));
  assert.deepEqual(task.acceptance_criteria, ["first equals 10", "second equals 20"]);
  assert.equal(syncChatChanges(options).cached, true);
  assert.equal(controlEvents(options.target, "verification.run").filter(event => event.task_id === result.verification_task_id).length, 1);
});

test("filesystem case aliases reuse the exact combined preview without weakening task ownership", t => {
  const options = fixture(t), alias = options.target.toUpperCase();
  if (!fs.existsSync(alias)) { t.skip("This filesystem does not resolve case aliases."); return; }
  const before = sourceState(options), first = syncChatChanges(options);
  assert.equal(first.status, "SYNCED", JSON.stringify(first.local_checks));
  const candidate = workspace => ({ execution_root: workspace.execution_root.toUpperCase(), branch: workspace.branch, base_commit: workspace.base_commit, task_id: workspace.task_id });
  const aliased = syncChatChanges({ target: alias, left: candidate(options.left), right: candidate(options.right) });
  assert.equal(aliased.status, "SYNCED", JSON.stringify(aliased.local_checks));
  assert.equal(aliased.cached, true);
  assert.equal(aliased.preview_root, first.preview_root);
  assert.equal(aliased.preview_fingerprint, first.preview_fingerprint);
  assert.equal(controlEvents(options.target, "verification.run").filter(event => event.task_id === first.verification_task_id).length, 1);
  assert.deepEqual(sourceState(options), before);
});

test("dirty CRLF task edits pass real combined checks while raw EOL drift cannot reuse their cache", t => {
  const options = fixture(t);
  git(options.target, "config", "core.autocrlf", "true");
  for (const workspace of [options.left, options.right]) {
    const file = path.join(workspace.execution_root, "app.mjs");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replaceAll("\n", "\r\n"));
  }
  const before = sourceState(options), first = syncChatChanges(options);
  assert.equal(first.status, "SYNCED", JSON.stringify(first.local_checks));
  assert.equal(first.local_checks.checks[0].status, "PASSED");
  assert.deepEqual(sourceState(options), before);
  assert.equal(syncChatChanges(options).cached, true);
  const file = path.join(options.left.execution_root, "app.mjs");
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n"));
  const changed = syncChatChanges(options);
  assert.equal(changed.status, "SYNCED", JSON.stringify(changed.local_checks));
  assert.equal(changed.cached, false);
  assert.equal(changed.analysis.merge.tree, first.analysis.merge.tree);
  assert.notEqual(changed.preview_fingerprint, first.preview_fingerprint);
  assert.equal(controlEvents(options.target, "verification.run").filter(event => [first.verification_task_id, changed.verification_task_id].includes(event.task_id)).length, 2);
});

test("an interrupted owned preview retries exact pinned EOL setup without replacing either source task", t => {
  const options = fixture(t), source = path.join(options.target, "check.mjs"), original = fs.readFileSync(source);
  git(options.target, "config", "core.autocrlf", "true");
  const before = sourceState(options);
  fs.writeFileSync(source, "process.exit(1);\n");
  const interrupted = syncChatChanges(options);
  assert.equal(interrupted.status, "VERIFICATION_UNAVAILABLE");
  assert.ok(interrupted.preview_root);
  assert.match(interrupted.local_checks.blockers.join(" "), /source changed/);
  assert.equal(fs.readFileSync(source, "utf8"), "process.exit(1);\n");
  fs.writeFileSync(source, original);
  const resumed = syncChatChanges(options);
  assert.equal(resumed.status, "SYNCED", JSON.stringify(resumed.local_checks));
  assert.equal(resumed.preview_root, interrupted.preview_root);
  assert.deepEqual(fs.readFileSync(path.join(resumed.preview_root, "check.mjs")), original);
  assert.equal(resumed.cached, false);
  assert.equal(syncChatChanges(options).cached, true);
  assert.deepEqual(sourceState(options), before);
});

test("text conflicts request autonomous repair without writing either task or asking a human", t => {
  const options = fixture(t);
  fs.writeFileSync(path.join(options.right.execution_root, "app.mjs"), code(99, 2));
  const before = sourceState(options), result = syncChatChanges(options);
  assert.equal(result.status, "AUTO_REPAIR_REQUIRED");
  assert.equal(result.human_required, false);
  assert.ok(result.affected_files.includes("app.mjs"));
  assert.equal(result.local_checks.status, "NOT_RUN");
  assert.deepEqual(sourceState(options), before);
  assert.equal(fs.existsSync(path.join(options.target, ".ai-agent-kit/chat-sync")), false);
});

test("individually compatible code with failing combined behavior cannot pass sync", t => {
  const options = fixture(t, 25), before = sourceState(options);
  execFileSync(process.execPath, ["check.mjs"], { cwd: options.left.execution_root });
  execFileSync(process.execPath, ["check.mjs"], { cwd: options.right.execution_root });
  const result = syncChatChanges(options);
  assert.equal(result.status, "CHECKS_FAILED");
  assert.equal(result.local_checks.status, "BLOCKED");
  assert.equal(result.local_checks.checks[0].status, "FAILED");
  assert.equal(result.human_required, false);
  assert.deepEqual(sourceState(options), before);
});

test("source changes during configured checks invalidate their result", t => {
  const options = fixture(t); let changed = false;
  const result = syncChatChanges({ ...options, onProgress(event) {
    if (!changed && event.status === "RUNNING") { fs.writeFileSync(path.join(options.left.execution_root, "app.mjs"), code(11, 2)); changed = true; }
  } });
  assert.equal(changed, true);
  assert.equal(result.status, "STALE");
  assert.equal(result.local_checks.status, "STALE");
  assert.equal(result.human_required, false);
});

test("preview tampering cannot reuse cached checks or validate a different merged candidate", t => {
  const options = fixture(t), first = syncChatChanges(options);
  assert.equal(first.status, "SYNCED");
  fs.writeFileSync(path.join(first.preview_root, "app.mjs"), code());
  const result = syncChatChanges(options);
  assert.equal(result.status, "VERIFICATION_UNAVAILABLE");
  assert.ok(result.local_checks.blockers.some(reason => reason.includes("tracked edits")));
  assert.equal(fs.readFileSync(path.join(first.preview_root, "app.mjs"), "utf8"), code(), "preserve unexpected edits for recovery");
});

test("symlinked or unowned preview paths preserve outside and existing user files", t => {
  const options = fixture(t), outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "aak-sync-outside-")));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  const syncRoot = path.join(options.target, ".ai-agent-kit/chat-sync");
  fs.symlinkSync(outside, syncRoot, "dir");
  assert.equal(syncChatChanges(options).status, "VERIFICATION_UNAVAILABLE");
  assert.deepEqual(fs.readdirSync(outside), []);
  fs.unlinkSync(syncRoot);
  const initial = syncChatChanges(options);
  assert.equal(initial.status, "SYNCED");
  const collision = initial.preview_root;
  const common = git(options.target, "rev-parse", "--path-format=absolute", "--git-common-dir");
  fs.unlinkSync(path.join(common, "ai-agent-kit/chat-sync", `${initial.preview_fingerprint}.json`));
  fs.writeFileSync(path.join(collision, "keep.txt"), "user-owned");
  const result = syncChatChanges(options);
  assert.equal(result.status, "VERIFICATION_UNAVAILABLE");
  assert.equal(fs.readFileSync(path.join(collision, "keep.txt"), "utf8"), "user-owned");
});

test("dead checker locks recover automatically while live checker ownership is preserved", t => {
  const options = fixture(t), first = syncChatChanges(options);
  assert.equal(first.status, "SYNCED");
  const common = git(options.target, "rev-parse", "--path-format=absolute", "--git-common-dir");
  const lock = path.join(common, "ai-agent-kit/chat-sync", `${first.preview_fingerprint}.json.lock`);
  const writeOwner = pid => fs.writeFileSync(lock, JSON.stringify({ pid, nonce: crypto.randomUUID(), fingerprint: first.preview_fingerprint, created_at: new Date().toISOString() }), { mode: 0o600 });
  writeOwner(process.pid);
  const live = fs.readFileSync(lock, "utf8");
  assert.equal(syncChatChanges(options).status, "RUNNING");
  assert.equal(fs.readFileSync(lock, "utf8"), live);
  const child = spawnSync(process.execPath, ["-e", "process.exit(0)"]);
  assert.equal(child.status, 0);
  writeOwner(child.pid);
  const recovered = syncChatChanges(options);
  assert.equal(recovered.status, "SYNCED");
  assert.equal(recovered.cached, true);
  assert.equal(fs.existsSync(lock), false);
});

test("requirement changes get their own preview and cannot inherit a prior task's checks", t => {
  const options = fixture(t), first = syncChatChanges(options);
  assert.equal(first.status, "SYNCED");
  const file = path.join(options.left.execution_root, ".ai-agent-kit/runtime/tasks/LEFT.json");
  const task = JSON.parse(fs.readFileSync(file, "utf8"));
  task.acceptance_criteria.push("Keep the combined sum below 35");
  fs.writeFileSync(file, JSON.stringify(task));
  const updated = syncChatChanges(options);
  assert.equal(updated.status, "SYNCED");
  assert.equal(updated.candidate_fingerprint, first.candidate_fingerprint);
  assert.notEqual(updated.preview_fingerprint, first.preview_fingerprint);
  assert.notEqual(updated.verification_task_id, first.verification_task_id);
  assert.equal(updated.cached, false);
  // Force an actual run, then change a requirement again during that run.
  task.acceptance_criteria.push("Additional source requirement"); fs.writeFileSync(file, JSON.stringify(task));
  const runningDrift = syncChatChanges({ ...options, onProgress(event) {
    if (event.status === "RUNNING") { task.goal = "Changed during verification"; fs.writeFileSync(file, JSON.stringify(task)); }
  } });
  assert.equal(runningDrift.status, "STALE");
});

test("origin and owned chat roots reuse one verified preview despite different branch heads", t => {
  const options = fixture(t);
  for (const workspace of [options.left, options.right]) {
    git(workspace.execution_root, "add", "app.mjs"); git(workspace.execution_root, "commit", "-qm", `change ${workspace.task_id}`);
  }
  const first = syncChatChanges(options);
  assert.equal(first.status, "SYNCED", JSON.stringify(first.local_checks));
  for (const target of [options.left.execution_root, options.right.execution_root]) {
    const current = syncChatChanges({ ...options, target });
    assert.equal(current.status, "SYNCED", JSON.stringify(current.local_checks));
    assert.equal(current.preview_root, first.preview_root); assert.equal(current.candidate_fingerprint, first.candidate_fingerprint);
    assert.equal(current.cached, true);
  }
  assert.equal(controlEvents(options.target, "verification.run").filter(event => event.task_id === first.verification_task_id).length, 1);
});

test("foreign targets and forged task origins cannot choose the combined preview root", t => {
  const options = fixture(t), foreign = fixture(t), before = sourceState(options);
  for (const candidate of [
    { ...options, target: foreign.target },
    { ...options, left: { ...options.left, origin_root: foreign.target } },
    { ...options, left: { ...options.left, origin_root: options.right.execution_root } }
  ]) {
    const result = syncChatChanges(candidate);
    assert.equal(result.status, "VERIFICATION_UNAVAILABLE");
    assert.equal(result.local_checks.status, "BLOCKED");
  }
  assert.deepEqual(sourceState(options), before);
  assert.equal(fs.existsSync(path.join(options.target, ".ai-agent-kit/chat-sync")), false);
});

for (const storageFailure of [true, false]) test(`grouped preview ownership survives ${storageFailure ? "receipt storage failure after timeout" : "successful checks until inherited children exit"}`, { skip: process.platform === "win32" }, async t => {
  const childCode = "const fs=require('node:fs');process.on('SIGTERM',()=>{});fs.writeFileSync('.ai-agent-kit/group-child.pid',String(process.pid));setTimeout(()=>process.exit(0),30000);";
  const source = `import fs from 'node:fs';import{spawn}from'node:child_process';import{first,second}from'./app.mjs';if(first()+second()!==30)process.exit(1);fs.appendFileSync('.ai-agent-kit/group-check-starts.log','started\\n');${storageFailure ? "fs.writeFileSync('.ai-agent-kit/runtime/executions','storage unavailable');" : ""}const child=spawn(process.execPath,['-e',${JSON.stringify(childCode)}],{stdio:'ignore'});child.unref();for(let attempt=0;!fs.existsSync('.ai-agent-kit/group-child.pid')&&attempt<50;attempt++)await new Promise(resolve=>setTimeout(resolve,20));${storageFailure ? "process.on('SIGTERM',()=>{});setInterval(()=>{},1000);" : "process.exit(0);"}\n`;
  const options = fixture(t, 35, false, { source, timeout_ms: storageFailure ? 1500 : 5000 });
  const moduleUrl = pathToFileURL(path.resolve("src/chat-sync.mjs")).href;
  const script = `import{syncChatChanges}from ${JSON.stringify(moduleUrl)};console.log(JSON.stringify(syncChatChanges(${JSON.stringify(options)})));`;
  const worker = spawn(process.execPath, ["--input-type=module", "-e", script], { cwd: options.target, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  let groupGone = false, terminationSent = false, primaryError;
  const signalGroup = signal => {
    try { return process.kill(-worker.pid, signal); }
    catch (error) { if (error.code === "ESRCH") groupGone = true; throw error; }
  };
  try {
    const result = await new Promise((resolve, reject) => {
      let stdout = "", stderr = "";
      worker.stdout.on("data", data => { stdout += data; }); worker.stderr.on("data", data => { stderr += data; });
      worker.on("error", reject);
      worker.on("close", code => { try { assert.equal(code, 0, stderr); resolve(JSON.parse(stdout)); } catch (error) { reject(error); } });
    });
    assert.equal(result.status, storageFailure ? "CHECKS_FAILED" : "SYNCED", JSON.stringify(result.local_checks));
    if (storageFailure) {
      assert.ok(result.local_checks.blockers.some(reason => /ENOTDIR|not a directory/.test(reason)), "the actual receipt write failed after command timeout");
      assert.equal(result.local_checks.checks[0].status, "NOT_RUN", "the exception occurred before a TOOL_ERROR receipt could be published");
    }
    const childPid = Number(fs.readFileSync(path.join(result.preview_root, ".ai-agent-kit/group-child.pid"), "utf8"));
    process.kill(childPid, 0); signalGroup(0);
    assert.throws(() => process.kill(worker.pid, 0), error => error.code === "ESRCH", "the verification group leader has exited");
    const common = git(options.target, "rev-parse", "--path-format=absolute", "--git-common-dir");
    const lockFile = path.join(common, "ai-agent-kit/chat-sync", `${result.preview_fingerprint}.json.lock`);
    const lock = fs.readFileSync(lockFile, "utf8");
    assert.equal(JSON.parse(lock).pid, worker.pid);
    assert.equal(syncChatChanges(options).status, "RUNNING", "competing coordination cannot steal the live descendant group preview");
    assert.equal(fs.readFileSync(lockFile, "utf8"), lock);
    assert.equal(fs.readFileSync(path.join(result.preview_root, ".ai-agent-kit/group-check-starts.log"), "utf8"), "started\n");
    signalGroup("SIGKILL");
    terminationSent = true;
    await assertGroupExited(worker.pid, (_pid, signal) => signalGroup(signal));
    groupGone = true;
    const recovered = syncChatChanges({ ...options, ...(storageFailure ? { prepareOnly: true } : {}) });
    assert.equal(recovered.status, storageFailure ? "PREPARED" : "SYNCED", JSON.stringify(recovered.local_checks));
    if (!storageFailure) {
      assert.equal(recovered.cached, true, "completed successful evidence is reused after group cleanup");
      assert.equal(controlEvents(options.target, "verification.run").filter(event => event.task_id === result.verification_task_id).length, 1);
    }
    assert.equal(fs.readFileSync(path.join(result.preview_root, ".ai-agent-kit/group-check-starts.log"), "utf8"), "started\n", "lock recovery does not execute another check");
  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    // An observed-dead numeric group may be reused. Never signal it again;
    // a successful termination request also needs no repeat while reaping.
    if (!groupGone && !terminationSent) try { signalGroup("SIGKILL"); } catch (error) {
      if (error.code !== "ESRCH") {
        if (primaryError) throw new AggregateError([primaryError, error], "Grouped preview assertion and cleanup both failed.");
        throw error;
      }
    }
    await sleep(100);
  }
});
