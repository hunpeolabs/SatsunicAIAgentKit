import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadInstallationFiles } from "../src/assets.mjs";
import { bindChatTask, inspectChatSession, resolveChatTask, startChatSession } from "../src/chat-session.mjs";
import { runChatLifecycle, runChatStop, stopHookOutput } from "../src/chat-hooks.mjs";
import { installVerificationPolicy, verificationDecision } from "../src/verification.mjs";
import { controlEvents, controlMutation } from "../src/managed-control.mjs";
import { activeChatWorkspaces, coordinateChatTask, noteChatEdit } from "../src/chat-coordination.mjs";
import { analyzeChatChanges, planChatMergeRequests } from "../src/chat-change-analysis.mjs";
import { readOutput, storeOutput } from "../src/context-output.mjs";
import { readHostWorkResult } from "../src/host-work-bridge.mjs";

const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const claudeSettings = JSON.parse(loadInstallationFiles({ include: file => file === ".claude/settings.json" }).get(".claude/settings.json"));
const stopTimeoutMs = claudeSettings.hooks.Stop.flatMap(entry => entry.hooks).find(entry => entry.command.includes(" stop")).timeout * 1000;
const app = `export function left() {\n  return 1;\n}\n\n// Keep independent function edits on separate hunks.\n// Both tasks still edit the same source file.\n// The harness checks Git's actual commit comparisons.\n\nexport function right() {\n  return 2;\n}\n`;
const put = (root, relative, content) => {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
};
const git = (root, ...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "aak-chat-coordination-"));
  const root = path.join(directory, "repository"); fs.mkdirSync(root);
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  git(root, "init", "-q", "-b", "dev");
  git(root, "config", "user.name", "Coordination fixture");
  git(root, "config", "user.email", "fixture@example.invalid");
  git(root, "config", "core.autocrlf", "true");
  put(root, ".gitignore", ".ai-agent-kit/\nnode_modules/\n");
  put(root, "README.md", "Existing application: left and right calculate independent values.\n");
  put(root, "app.mjs", app);
  put(root, "left.mjs", "export function independentLeft() { return 1; }\n");
  put(root, "right.mjs", "export function independentRight() { return 2; }\n");
  put(root, "check.cjs", "const fs=require('node:fs'); const source=fs.readFileSync('app.mjs','utf8'); fs.appendFileSync('.ai-agent-kit/checks.log',process.cwd()+'\\n'); const left=Number(fs.readFileSync('left.mjs','utf8').match(/return (\\d+);/)[1]); const right=Number(fs.readFileSync('right.mjs','utf8').match(/return (\\d+);/)[1]); if(!/return (1|10|100);/.test(source)||!/return (2|20);/.test(source)||source.includes('BROKEN')||left+right>21)process.exit(1);\n");
  const installed = loadInstallationFiles({ include: file => /^\.ai\/scripts\/(?:chat_session|final_task_report|governed_action_gateway|policy_guard|kit)\.mjs$/.test(file) });
  for (const [file, content] of installed) put(root, file, content);
  put(root, ".ai/verification.json", JSON.stringify({ schema_version: 1, review_required: false, checks: [{ id: "regression", kind: "test", command: process.execPath, args: ["check.cjs"], parser: "exit", required: true, commit: true, timeout_ms: 5000, tool_version: process.version }] }));
  git(root, "add", "."); git(root, "commit", "-qm", "fixture: commit application and installed hooks");
  installVerificationPolicy({ target: root });
  return fs.realpathSync(root);
}
function environment(sessionId, extra = {}) {
  const env = { ...process.env, CODEX_THREAD_ID: sessionId, AI_AGENT_KIT_ADAPTER: "codex" };
  for (const key of ["AI_AGENT_KIT_TASK_ID", "AAK_HOST_ADAPTER", "AAK_HOST_SESSION_ID", "AAK_HOST_WORK_BRIDGE"]) delete env[key];
  return { ...env, ...extra };
}
function work(root, sessionId, id, extra = []) {
  const result = spawnSync(process.execPath, [path.join(source, "bin/ai-agent-kit.mjs"), "work", "--id", id, "--goal", "Fix existing app.mjs calculations", "--acceptance", "Both calculations preserve their agreed behavior", "--target", root, "--format", "json", ...extra], { cwd: root, env: environment(sessionId), encoding: "utf8", timeout: 30000 });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  return JSON.parse(result.stdout);
}
function workAsync(root, sessionId, id) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(source, "bin/ai-agent-kit.mjs"), "work", "--id", id, "--goal", "Fix existing app.mjs calculations", "--acceptance", "Both calculations preserve their agreed behavior", "--target", root, "--format", "json"], { cwd: root, env: environment(sessionId), stdio: ["ignore", "pipe", "pipe"], timeout: 30000 });
    let stdout = "", stderr = "";
    child.stdout.on("data", value => { stdout += value; }); child.stderr.on("data", value => { stderr += value; });
    child.on("error", reject); child.on("close", code => resolve({ code, stdout, stderr }));
  });
}
function begin(root, sessionId, adapter = "codex") { return startChatSession({ target: root, adapter, sessionId }); }
function hook(root, sessionId, file, event = {}, extra = {}, args = []) {
  const startedAt = performance.now();
  const timeout = file === "final_task_report" ? stopTimeoutMs : 30000;
  const result = spawnSync(process.execPath, [path.join(root, ".ai/scripts", `${file}.mjs`), ...args], { cwd: root, env: environment(sessionId, extra), input: JSON.stringify({ cwd: root, session_id: sessionId, ...event }), encoding: "utf8", timeout });
  assert.equal(result.status, 0, JSON.stringify({ file, timeout_ms: timeout, elapsed_ms: performance.now() - startedAt, status: result.status, signal: result.signal, error: result.error && { code: result.error.code, message: result.error.message }, stdout: result.stdout, stderr: result.stderr }));
  return JSON.parse(result.stdout);
}
function targetOf(root, sessionId) {
  const current = inspectChatSession({ target: root, adapter: "codex", sessionId });
  assert.ok(current.execution_root, "new writable chat has an explicit execution root");
  return current.execution_root;
}

test("C01: real CLI routes two writers to separate branches without touching staged or unstaged origin WIP", t => {
  const root = fixture(t);
  put(root, "staged.txt", "keep staged\n"); git(root, "add", "staged.txt");
  put(root, "README.md", "keep unstaged origin notes\n"); put(root, "untracked.txt", "keep untracked\n");
  const before = git(root, "status", "--porcelain=v1");
  const staged = git(root, "diff", "--cached", "--binary");
  const unstaged = git(root, "diff", "--binary");
  begin(root, "writer-a"); begin(root, "writer-b");
  const a = work(root, "writer-a", "TASK-A"), b = work(root, "writer-b", "TASK-B");
  const left = targetOf(root, "writer-a"), right = targetOf(root, "writer-b");
  assert.notEqual(left, root); assert.notEqual(right, root); assert.notEqual(left, right);
  assert.equal(a.workspace.execution_root, left); assert.equal(b.workspace.execution_root, right);
  assert.equal(a.workspace.origin_root, root); assert.equal(b.workspace.origin_root, root);
  assert.notEqual(a.workspace.branch, b.workspace.branch);
  assert.equal(a.workspace.base_commit, b.workspace.base_commit);
  assert.equal(git(root, "status", "--porcelain=v1"), before);
  assert.equal(git(root, "diff", "--cached", "--binary"), staged);
  assert.equal(git(root, "diff", "--binary"), unstaged);
  assert.equal(fs.existsSync(path.join(left, "staged.txt")), false, "uncommitted origin changes are never silently copied");
  assert.equal(fs.existsSync(path.join(right, "untracked.txt")), false);
  for (const [sessionId, execution] of [["writer-a", left], ["writer-b", right]]) {
    assert.equal(inspectChatSession({ target: execution, adapter: "codex", sessionId }).execution_root, execution);
    assert.equal(resolveChatTask({ target: root, adapter: "codex", event: { cwd: root, session_id: sessionId } }).target, execution);
  }
});

test("C02: same-file task commits and Stop verification remain independent", t => {
  const root = fixture(t); begin(root, "writer-a"); begin(root, "writer-b");
  const a = work(root, "writer-a", "TASK-A"), b = work(root, "writer-b", "TASK-B");
  const left = targetOf(root, "writer-a"), right = targetOf(root, "writer-b");
  put(left, "app.mjs", app.replace("return 1;", "return 10;"));
  put(right, "app.mjs", app.replace("return 2;", "return 20;"));
  git(left, "add", "app.mjs"); git(left, "commit", "-qm", "fix(left): update left calculation");
  git(right, "add", "app.mjs"); git(right, "commit", "-qm", "fix(right): update right calculation");
  const diffA = git(root, "diff", `${a.workspace.base_commit}...${a.workspace.branch}`, "--", "app.mjs");
  const diffB = git(root, "diff", `${b.workspace.base_commit}...${b.workspace.branch}`, "--", "app.mjs");
  assert.match(diffA, /\+  return 10;/); assert.doesNotMatch(diffA, /\+  return 20;/);
  assert.match(diffB, /\+  return 20;/); assert.doesNotMatch(diffB, /\+  return 10;/);
  assert.equal(fs.readFileSync(path.join(root, "app.mjs"), "utf8"), app);
  const descriptors = { target: root, left: { ...a.workspace, task_id: "TASK-A" }, right: { ...b.workspace, task_id: "TASK-B" } };
  const analysis = analyzeChatChanges(descriptors);
  assert.equal(analysis.status, "INDEPENDENT", JSON.stringify(analysis));
  assert.equal(analysis.merge.status, "CLEAN");
  assert.equal(analysis.human_required, false);
  const plan = planChatMergeRequests({ ...descriptors, base_ref: "dev", analysis });
  assert.equal(plan.mode, "INDEPENDENT");
  assert.equal(plan.merge_requests.length, 2);
  assert.deepEqual(plan.merge_requests.map(mr => mr.task_id), ["TASK-A", "TASK-B"]);
  assert.deepEqual(plan.merge_requests.map(mr => mr.branch), [a.workspace.branch, b.workspace.branch]);
  assert.ok(plan.merge_requests.every(mr => mr.base_ref === "dev" && mr.own_changes_only));
  for (const [sessionId, id, execution] of [["writer-a", "TASK-A", left], ["writer-b", "TASK-B", right]]) {
    const report = runChatStop({ target: root, adapter: "codex", event: { cwd: root, session_id: sessionId }, env: {} });
    assert.equal(report.status, "PASSED", JSON.stringify(report.blockers));
    assert.equal(verificationDecision({ target: execution, id }).status, "PASSED");
    assert.equal(fs.readFileSync(path.join(execution, ".ai-agent-kit/checks.log"), "utf8"), `${execution}\n`);
  }
  assert.equal(fs.existsSync(path.join(root, ".ai-agent-kit/checks.log")), false);
  put(right, "app.mjs", `${fs.readFileSync(path.join(right, "app.mjs"), "utf8")}\n// BROKEN\n`);
  assert.equal(runChatStop({ target: root, adapter: "codex", event: { cwd: root, session_id: "writer-b" }, env: {} }).status, "BLOCKED");
  assert.equal(verificationDecision({ target: left, id: "TASK-A" }).status, "PASSED", "other task writes do not invalidate task A evidence");
});

test("C03: installed hooks permit reads and new intake while retrying wrong-root edits without human approval", t => {
  const root = fixture(t); begin(root, "writer-a"); begin(root, "writer-b"); work(root, "writer-a", "TASK-A");
  const left = targetOf(root, "writer-a");
  assert.deepEqual(hook(root, "writer-b", "governed_action_gateway", { hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: "app.mjs" } }), {});
  const unbound = hook(root, "writer-b", "governed_action_gateway", { hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: "app.mjs" } });
  assert.equal(unbound.hookSpecificOutput.permissionDecision, "deny");
  const intake = hook(root, "writer-b", "governed_action_gateway", { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: 'node .ai/scripts/kit.mjs work --id TASK-B --goal "Fix existing app.mjs calculations" --acceptance "Preserve calculation behavior" --format json' } });
  assert.equal(intake.hookSpecificOutput?.permissionDecision, undefined, JSON.stringify(intake));
  assert.ok(targetOf(root, "writer-b"));
  const wrong = hook(root, "writer-a", "governed_action_gateway", { hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: "app.mjs" } });
  assert.equal(wrong.hookSpecificOutput.permissionDecision, "deny");
  assert.match(wrong.hookSpecificOutput.permissionDecisionReason, new RegExp(left.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  const correct = hook(root, "writer-a", "governed_action_gateway", { hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: path.join(left, "app.mjs") } });
  assert.equal(correct.hookSpecificOutput?.permissionDecision, undefined, JSON.stringify(correct));
  const shell = hook(root, "writer-a", "governed_action_gateway", { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "touch application-marker" } });
  assert.equal(shell.hookSpecificOutput.permissionDecision, "deny");
  const correctShell = hook(root, "writer-a", "governed_action_gateway", { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "touch application-marker", workdir: left } });
  assert.equal(correctShell.hookSpecificOutput?.permissionDecision, undefined, JSON.stringify(correctShell));
});

test("C04: resume and child SessionStart retain the owner, and another chat or repository cannot borrow it", t => {
  const root = fixture(t), other = fixture(t); begin(root, "writer-a"); work(root, "writer-a", "TASK-A");
  const execution = targetOf(root, "writer-a");
  for (const at of [root, execution]) {
    const resumed = runChatLifecycle({ target: at, adapter: "codex", event: { hook_event_name: "SessionStart", session_id: "writer-a", cwd: at, source: "resume" }, env: {} });
    assert.match(resumed.hookSpecificOutput.additionalContext, /TASK-A/);
    assert.equal(inspectChatSession({ target: at, adapter: "codex", sessionId: "writer-a" }).execution_root, execution);
  }
  const again = work(root, "writer-a", "TASK-A"); assert.equal(again.workspace.execution_root, execution);
  begin(root, "writer-b");
  assert.equal(inspectChatSession({ target: execution, adapter: "codex", sessionId: "writer-b" }), null);
  assert.equal(inspectChatSession({ target: other, adapter: "codex", sessionId: "writer-a" }), null);
  assert.throws(() => resolveChatTask({ target: other, adapter: "codex", event: { cwd: execution, session_id: "writer-a" } }), /workspace|root|register|repository/i);
  const theft = spawnSync(process.execPath, [path.join(source, "bin/ai-agent-kit.mjs"), "work", "--id", "TASK-A", "--target", root, "--format", "json"], { cwd: root, env: environment("writer-b"), encoding: "utf8", timeout: 30000 });
  assert.notEqual(theft.status, 0); assert.match(theft.stderr + theft.stdout, /another conversation|belongs|owner/i);
  assert.equal(targetOf(root, "writer-a"), execution);
});

test("C05: concurrent processes cannot claim the same task, while distinct tasks both start", async t => {
  const root = fixture(t); begin(root, "writer-a"); begin(root, "writer-b");
  const same = await Promise.all([workAsync(root, "writer-a", "TASK-SAME"), workAsync(root, "writer-b", "TASK-SAME")]);
  assert.equal(same.filter(result => result.code === 0).length, 1, JSON.stringify(same));
  const loser = same[0].code === 0 ? "writer-b" : "writer-a";
  const next = work(root, loser, "TASK-OTHER");
  assert.ok(next.workspace.execution_root);
  const active = new Map(controlEvents(root, "chat.session").map(event => [event.session_key, event]));
  assert.equal([...active.values()].filter(current => current.task_id === "TASK-SAME").length, 1);
  assert.equal([...active.values()].filter(current => current.task_id === "TASK-OTHER").length, 1);
});

test("C06: installed approval hook uses this task's execution scope and cannot inherit origin approval", t => {
  const root = fixture(t); begin(root, "writer-a"); work(root, "writer-a", "TASK-A");
  const execution = targetOf(root, "writer-a");
  const approval = "Plan ID/version: fixture-plan/1\nRepository intelligence gate status: DEGRADED\nApproval status: APPROVED\nApprover: fixture-owner\nApproval timestamp or task reference: fixture-task\nApproved paths:\n- `app.mjs`\n";
  put(root, ".ai/local/implementation-approval.md", approval);
  const invoke = file_path => hook(root, "writer-a", "policy_guard", { hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path } }, {}, ["--approval"]);
  assert.equal(invoke(path.join(execution, "app.mjs")).hookSpecificOutput.permissionDecision, "deny", "origin approval must not silently authorize a different task");
  put(execution, ".ai/local/implementation-approval.md", approval);
  assert.deepEqual(invoke(path.join(execution, "app.mjs")), {});
  assert.equal(invoke(path.join(root, "app.mjs")).hookSpecificOutput.permissionDecision, "deny", "approval remains restricted to execution workspace");
});

test("C07: the next task started from a completed task's cwd gets its own correctly routed workspace", t => {
  const root = fixture(t); begin(root, "writer-a"); work(root, "writer-a", "TASK-A");
  const first = targetOf(root, "writer-a");
  assert.equal(runChatStop({ target: root, adapter: "codex", event: { cwd: root, session_id: "writer-a" }, env: {} }).status, "PASSED");
  const next = work(first, "writer-a", "TASK-NEXT");
  const second = targetOf(root, "writer-a");
  assert.notEqual(second, first);
  assert.equal(next.workspace.origin_root, root);
  assert.equal(next.routing.target, second);
  assert.equal(next.routing.workspace_root, second);
  assert.equal(fs.existsSync(path.join(first, ".ai-agent-kit/runtime/tasks/TASK-A.json")), true, "old task recovery is retained");
  assert.equal(fs.existsSync(path.join(second, ".ai-agent-kit/runtime/tasks/TASK-NEXT.json")), true);
});

test("C08: installed Claude lifecycle routes edits and Stop to its own task workspace", t => {
  const root = fixture(t), envFile = path.join(root, ".ai-agent-kit/claude-session.env");
  fs.mkdirSync(path.dirname(envFile), { recursive: true });
  const extra = { AI_AGENT_KIT_ADAPTER: "claude", CLAUDE_ENV_FILE: envFile };
  const start = hook(root, "claude-a", "chat_session", { hook_event_name: "SessionStart" }, extra);
  assert.match(start.hookSpecificOutput.additionalContext, /binding is ready/);
  assert.match(fs.readFileSync(envFile, "utf8"), /AAK_HOST_SESSION_ID=claude-a/);
  const result = spawnSync(process.execPath, [path.join(source, "bin/ai-agent-kit.mjs"), "work", "--target", root, "--id", "CLAUDE-A", "--goal", "Fix existing app.mjs calculations", "--acceptance", "Calculations preserve expected behavior", "--format", "json"], { cwd: root, env: environment("unused", { ...extra, AAK_HOST_ADAPTER: "claude", AAK_HOST_SESSION_ID: "claude-a" }), encoding: "utf8", timeout: 30000 });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const workspace = JSON.parse(result.stdout).workspace;
  assert.notEqual(workspace.execution_root, root);
  assert.equal(inspectChatSession({ target: workspace.execution_root, adapter: "claude", sessionId: "claude-a" }).task_id, "CLAUDE-A");
  const invoke = input => hook(root, "claude-a", "governed_action_gateway", { hook_event_name: "PreToolUse", tool_name: "Write", tool_input: input }, extra);
  assert.equal(invoke({ file_path: "app.mjs" }).hookSpecificOutput.permissionDecision, "deny");
  assert.deepEqual(invoke({ file_path: path.join(workspace.execution_root, "app.mjs") }), {});
  assert.deepEqual(hook(root, "claude-a", "final_task_report", { hook_event_name: "Stop" }, extra), {});
  assert.equal(inspectChatSession({ target: root, adapter: "claude", sessionId: "claude-a" }).status, "COMPLETE");
  assert.equal(fs.readFileSync(path.join(workspace.execution_root, ".ai-agent-kit/checks.log"), "utf8"), `${workspace.execution_root}\n`);
});

test("C09: saved context output follows the execution workspace and rejects another task's reference", t => {
  const root = fixture(t); begin(root, "writer-a"); begin(root, "writer-b");
  work(root, "writer-a", "TASK-A"); work(root, "writer-b", "TASK-B");
  const left = targetOf(root, "writer-a"), right = targetOf(root, "writer-b");
  const scopedA = { target: left, id: "TASK-A", adapter: "codex", sessionId: "writer-a" };
  const saved = storeOutput(scopedA, "Preserve this task's complete tool observation.");
  assert.equal(saved.status, "STORED");
  assert.equal(readOutput({ ...scopedA, ref: saved.ref }).text, "Preserve this task's complete tool observation.");
  assert.equal(readOutput({ ...scopedA, target: root, ref: saved.ref }).text, "Preserve this task's complete tool observation.", "origin requests resolve to the owning task's output store");
  storeOutput({ target: right, id: "TASK-B", adapter: "codex", sessionId: "writer-b" }, "Different task observation.");
  assert.throws(() => readOutput({ target: right, id: "TASK-B", adapter: "codex", sessionId: "writer-b", ref: saved.ref }), /unavailable|outside|task|session/i);
  assert.throws(() => readOutput({ target: left, id: "TASK-A", adapter: "codex", sessionId: "writer-b", ref: saved.ref }), /bound|task|session/i);
});

test("C10: conflicting task changes get one automatic repair continuation, fresh peer checks and separate MRs", t => {
  const root = fixture(t); begin(root, "writer-a"); begin(root, "writer-b");
  work(root, "writer-a", "TASK-A"); work(root, "writer-b", "TASK-B");
  const left = targetOf(root, "writer-a"), right = targetOf(root, "writer-b");
  put(left, "app.mjs", app.replace("return 1;", "return 10;"));
  put(right, "app.mjs", app.replace("return 1;", "return 100;"));
  const invoke = extra => runChatStop({ target: root, adapter: "codex", event: { cwd: root, session_id: "writer-a", ...extra }, env: {} });
  const failed = invoke({});
  assert.equal(failed.status, "BLOCKED");
  assert.equal(failed.coordination.status, "AUTO_REPAIR_REQUIRED");
  assert.equal(failed.coordination.human_required, false);
  assert.equal(failed.coordination.repair_required, true);
  assert.equal(stopHookOutput(failed, {}).decision, "block", "one automatic repair turn is allowed");
  assert.equal(inspectChatSession({ target: root, adapter: "codex", sessionId: "writer-a" }).status, "ACTIVE", "a combined repair cannot be replaced by another task");
  const repeated = hook(root, "writer-a", "final_task_report", { hook_event_name: "Stop", stop_hook_active: true });
  assert.notEqual(repeated.decision, "block", "unchanged repeated Stop cannot create an infinite repair loop");
  assert.equal("continue" in repeated, false, "Codex Stop output must retain its native schema");
  assert.match(repeated.systemMessage, /BLOCKED/);
  assert.equal(controlEvents(root, "runner.turn").filter(event => event.task_id === "TASK-A").length, 1, "peer comparison does not consume another local verification retry");
  // The peer finishes a compatible replacement on a different function. The
  // next Stop must compare its new snapshot even though task A is unchanged.
  put(right, "app.mjs", app.replace("return 2;", "return 20;"));
  const repaired = invoke({ stop_hook_active: true });
  assert.equal(repaired.status, "PASSED", JSON.stringify(repaired.blockers));
  assert.equal(repaired.coordination.status, "CURRENT");
  assert.equal(repaired.coordination.merge_ready, true);
  assert.equal(repaired.coordination.results.length, 1);
  assert.equal(repaired.coordination.results[0].analysis.status, "INDEPENDENT");
  assert.equal(repaired.coordination.results[0].sync.status, "SYNCED");
  assert.equal(repaired.coordination.results[0].merge_request_plan.merge_requests.length, 2);
  assert.equal(inspectChatSession({ target: root, adapter: "codex", sessionId: "writer-a" }).status, "COMPLETE");
  assert.equal(fs.readFileSync(path.join(left, "app.mjs"), "utf8"), app.replace("return 1;", "return 10;"));
  assert.equal(fs.readFileSync(path.join(right, "app.mjs"), "utf8"), app.replace("return 2;", "return 20;"));
});

test("C11: same-file edit notices are automatic, deduplicated and preserve native permissions", t => {
  const root = fixture(t); begin(root, "writer-a"); begin(root, "writer-b");
  work(root, "writer-a", "TASK-A"); work(root, "writer-b", "TASK-B");
  const left = targetOf(root, "writer-a"), right = targetOf(root, "writer-b");
  const invoke = (sessionId, at) => hook(root, sessionId, "governed_action_gateway", { hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: path.join(at, "app.mjs") } });
  assert.deepEqual(invoke("writer-a", left), {});
  const notice = invoke("writer-b", right);
  assert.match(notice.hookSpecificOutput.additionalContext, /TASK-A/);
  assert.equal(notice.hookSpecificOutput.permissionDecision, undefined, "notification must not grant native tool permission or prompt the user");
  assert.deepEqual(invoke("writer-b", right), {}, "unchanged overlap is not repeated on every edit");
  assert.equal(controlEvents(root, "chat.coordination.notice").length, 1);
});

test("edit notices retire delivered peers and notify fresh resumed edits without touching origin WIP", t => {
  const root = fixture(t); begin(root, "notice-a"); begin(root, "notice-b");
  work(root, "notice-a", "NOTICE-A"); work(root, "notice-b", "NOTICE-B");
  const left = inspectChatSession({ target: root, adapter: "codex", sessionId: "notice-a" });
  const right = inspectChatSession({ target: root, adapter: "codex", sessionId: "notice-b" });
  const unchangedApps = [left, right].map(session => fs.readFileSync(path.join(session.execution_root, "app.mjs")));
  put(root, "staged-notes.txt", "preserve staged notes\n"); git(root, "add", "staged-notes.txt");
  put(root, "README.md", "preserve unstaged notes\n"); put(root, "untracked-notes.txt", "preserve untracked notes\n");
  const before = { status: git(root, "status", "--porcelain=v1"), staged: git(root, "diff", "--cached", "--binary"), unstaged: git(root, "diff", "--binary") };
  const edit = session => noteChatEdit({ target: root, session, event: { cwd: session.execution_root, tool_name: "Write", tool_input: { file_path: path.join(session.execution_root, "app.mjs") } } });
  assert.equal(edit(left), null); assert.match(edit(right), /NOTICE-A/);
  for (const status of ["CLOSED", "MERGED"]) {
    controlMutation(root, (_, append) => append("delivery.unit", { unit: { id: "change", task_id: "NOTICE-A", status } }));
    assert.equal(edit(right), null, `${status} history must not send the active agent to compare a retired task`);
    const editsBefore = controlEvents(root, "chat.edit").filter(entry => entry.task_id === "NOTICE-A").length;
    edit(left);
    assert.equal(controlEvents(root, "chat.edit").filter(entry => entry.task_id === "NOTICE-A").length, editsBefore + 1, "a resumed edit records fresh activity even on exactly the same file");
    assert.match(edit(right), /NOTICE-A/, "new activity after delivery must warn again despite an older identical notice");
    assert.equal(edit(right), null, "unchanged active overlap remains deduplicated");
  }
  controlMutation(root, (_, append) => append("delivery.unit", { unit: { id: "change", task_id: "NOTICE-A", status: "PR_OPEN" } }));
  const pending = noteChatEdit({ target: root, session: right, event: { cwd: right.execution_root, tool_name: "Write", tool_input: { file_path: path.join(right.execution_root, "left.mjs") } } });
  assert.equal(typeof pending, "string", "pending MRs remain visible when the active task expands its edit scope");
  assert.deepEqual({ status: git(root, "status", "--porcelain=v1"), staged: git(root, "diff", "--cached", "--binary"), unstaged: git(root, "diff", "--binary") }, before);
  assert.deepEqual(fs.readFileSync(path.join(left.execution_root, "app.mjs")), unchangedApps[0]);
  assert.deepEqual(fs.readFileSync(path.join(right.execution_root, "app.mjs")), unchangedApps[1]);
});

test("C12: two read-only reviews bind concurrently in origin without acquiring write authority", t => {
  const root = fixture(t); begin(root, "review-a"); begin(root, "review-b");
  const args = ["--intent", "review", "--goal", "Read-only review existing app.mjs; do not change files"];
  const a = work(root, "review-a", "REVIEW-A", args), b = work(root, "review-b", "REVIEW-B", args);
  assert.equal(a.routing.constraints.read_only, true); assert.equal(b.routing.constraints.read_only, true);
  assert.equal(a.workspace, undefined); assert.equal(b.workspace, undefined);
  for (const sessionId of ["review-a", "review-b"]) {
    assert.deepEqual(hook(root, sessionId, "governed_action_gateway", { hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: "app.mjs" } }), {});
    const denied = hook(root, sessionId, "governed_action_gateway", { hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: "app.mjs" } });
    assert.equal(denied.hookSpecificOutput.permissionDecision, "deny");
    assert.match(denied.hookSpecificOutput.permissionDecisionReason, /read-only/);
  }
  assert.equal(git(root, "status", "--porcelain=v1"), "");
});

test("C13: installed write routing rejects existing and dangling symlink escapes to origin", t => {
  const root = fixture(t); begin(root, "writer-a"); work(root, "writer-a", "TASK-A");
  const execution = targetOf(root, "writer-a");
  for (const [name, destination] of [["linked-existing", path.join(root, "app.mjs")], ["linked-new", path.join(root, "new-user-file.mjs")]]) {
    const file_path = path.join(execution, name);
    fs.symlinkSync(destination, file_path);
    const result = hook(root, "writer-a", "governed_action_gateway", { hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path } });
    assert.equal(result.hookSpecificOutput?.permissionDecision, "deny", `${name}: ${JSON.stringify(result)}`);
  }
  assert.equal(fs.existsSync(path.join(root, "new-user-file.mjs")), false);
  assert.equal(fs.readFileSync(path.join(root, "app.mjs"), "utf8"), app);
});

test("C14: an authorized read-only to writable correction moves the task into isolation", t => {
  const root = fixture(t); begin(root, "review-a"); begin(root, "review-b");
  const readOnly = ["--intent", "review", "--goal", "Read-only review existing app.mjs; do not change files"];
  work(root, "review-a", "REVIEW-A", readOnly); work(root, "review-b", "REVIEW-B", readOnly);
  const corrected = work(root, "review-a", "REVIEW-A", ["--intent", "fix", "--correction", "Implement the calculation fix now"]);
  assert.equal(corrected.routing.constraints.read_only, false);
  assert.notEqual(corrected.workspace.execution_root, root);
  assert.equal(corrected.routing.target, corrected.workspace.execution_root);
  assert.equal(inspectChatSession({ target: root, adapter: "codex", sessionId: "review-a" }).read_only, false);
  assert.equal(inspectChatSession({ target: root, adapter: "codex", sessionId: "review-b" }).read_only, true);
  const permitted = hook(root, "review-a", "governed_action_gateway", { hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: path.join(corrected.workspace.execution_root, "app.mjs") } });
  assert.equal(permitted.hookSpecificOutput?.permissionDecision, undefined);
  assert.equal(git(root, "status", "--porcelain=v1"), "");
});

test("C15: subsystem routing is relocated exactly once and resumes in the same task workspace", t => {
  const root = fixture(t); put(root, "worker/README.md", "Existing calculation component.\n");
  git(root, "add", "worker/README.md"); git(root, "commit", "-qm", "fixture: add worker component");
  begin(root, "writer-a");
  const created = work(root, "writer-a", "TASK-A", ["--subsystem", "worker"]);
  const execution = created.workspace.execution_root;
  assert.equal(created.routing.target, path.join(execution, "worker"));
  assert.equal(created.routing.workspace_root, execution);
  const resumed = work(execution, "writer-a", "TASK-A", ["--subsystem", "worker"]);
  assert.equal(resumed.workspace.execution_root, execution);
  assert.equal(resumed.routing.target, path.join(execution, "worker"));
  assert.equal(resumed.routing.workspace_root, execution);
});

test("C16: disjoint files and advisory-independent functions cannot bypass failing combined behavior", t => {
  const root = fixture(t); begin(root, "writer-a"); begin(root, "writer-b");
  work(root, "writer-a", "TASK-A"); work(root, "writer-b", "TASK-B");
  const left = targetOf(root, "writer-a"), right = targetOf(root, "writer-b");
  const untouchedRight = fs.readFileSync(path.join(left, "right.mjs")), untouchedLeft = fs.readFileSync(path.join(right, "left.mjs"));
  put(left, "left.mjs", "export function independentLeft() { return 10; }\n");
  put(right, "right.mjs", "export function independentRight() { return 20; }\n");
  const report = runChatStop({ target: root, adapter: "codex", event: { cwd: root, session_id: "writer-a" }, env: {} });
  assert.equal(report.coordination.results[0].analysis.status, "INDEPENDENT", "the declaration scan has no direct dependency edge");
  assert.equal(report.coordination.merge_ready, false, "advisory independence is not successful combined validation");
  assert.equal(report.status, "BLOCKED");
  assert.equal(report.coordination.results[0].sync.status, "CHECKS_FAILED");
  assert.equal(report.coordination.repair_required, true);
  assert.equal(report.coordination.human_required, false);
  assert.deepEqual(fs.readFileSync(path.join(left, "right.mjs")), untouchedRight);
  assert.deepEqual(fs.readFileSync(path.join(right, "left.mjs")), untouchedLeft);
});

test("C17: direct binding cannot borrow another conversation's owned workspace or change its task identity", t => {
  const root = fixture(t); begin(root, "writer-a"); const other = begin(root, "writer-b");
  const created = work(root, "writer-a", "TASK-A");
  const owner = inspectChatSession({ target: root, adapter: "codex", sessionId: "writer-a" });
  assert.throws(() => bindChatTask({ target: root, id: "TASK-A", session: other, workspace: created.workspace }), /owner|conversation|binding|workspace/i);
  assert.throws(() => bindChatTask({ target: root, id: "WRONG-TASK", session: owner, workspace: created.workspace }), /owner|task|binding|workspace/i);
  assert.equal(inspectChatSession({ target: root, adapter: "codex", sessionId: "writer-b" }).task_id, null);
  assert.equal(inspectChatSession({ target: root, adapter: "codex", sessionId: "writer-a" }).task_id, "TASK-A");
  assert.equal(fs.existsSync(path.join(created.workspace.execution_root, ".ai-agent-kit/runtime/tasks/WRONG-TASK.json")), false);
});

test("C18: trusted intake receipts follow the tool's execution cwd and native CLI consumes them without a second binding", t => {
  const root = fixture(t); begin(root, "writer-a"); begin(root, "writer-b");
  work(root, "writer-a", "TASK-A"); work(root, "writer-b", "TASK-B");
  const execution = targetOf(root, "writer-a");
  const operations = [
    { argv: ["chats", "status"], command: "node .ai/scripts/kit.mjs chats status" },
    { argv: ["chats", "compare", "--left", "TASK-A", "--right", "TASK-B"], command: "node .ai/scripts/kit.mjs chats compare --left TASK-A --right TASK-B" },
    { argv: ["work", "--id", "TASK-A", "--goal", "Fix existing app.mjs calculations", "--acceptance", "Both calculations preserve their agreed behavior", "--format", "json"], command: 'node .ai/scripts/kit.mjs work --id TASK-A --goal "Fix existing app.mjs calculations" --acceptance "Both calculations preserve their agreed behavior" --format json' }
  ];
  for (const operation of operations) {
    const output = hook(root, "writer-a", "governed_action_gateway", { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: operation.command, workdir: execution } });
    assert.equal(output.hookSpecificOutput?.permissionDecision, undefined, JSON.stringify(output));
    const receipt = readHostWorkResult(execution, "writer-a", operation.argv);
    assert.ok(receipt, `receipt must be stored for the native tool's execution directory: ${operation.command}`);
    assert.equal(receipt.code, 0, receipt.lines.join("\n"));
    assert.equal(readHostWorkResult(root, "writer-a", operation.argv), null, "origin receipt must not masquerade as the execution receipt");
    const bindingsBefore = controlEvents(root, "chat.session").length;
    const native = spawnSync(process.execPath, [path.join(execution, ".ai/scripts/kit.mjs"), ...operation.argv], { cwd: execution, env: environment("writer-a"), encoding: "utf8", timeout: 30000 });
    assert.equal(native.status, 0, native.stderr + native.stdout);
    assert.equal(native.stdout.trim(), receipt.lines.join("\n").trim());
    assert.equal(controlEvents(root, "chat.session").length, bindingsBefore, "native CLI consumes the trusted receipt instead of rebinding inside the protected Git store");
  }
});

test("C19: exact owned cd intake is bridged, while foreign roots and shell expansions never use the trusted bridge", async t => {
  const { parseHostWorkInvocation } = await import("../src/host-work-bridge.mjs");
  const root = fixture(t), foreign = fixture(t); begin(root, "writer-a"); work(root, "writer-a", "TASK-A");
  const execution = targetOf(root, "writer-a");
  const command = `cd '${execution}' && node .ai/scripts/kit.mjs chats status`;
  const event = { cwd: root, tool_name: "Bash", tool_input: { command } };
  assert.deepEqual(parseHostWorkInvocation({ event, originRoot: root, executionRoot: execution }), { argv: ["chats", "status"], root: fs.realpathSync.native(execution) });
  const output = hook(root, "writer-a", "governed_action_gateway", { ...event, hook_event_name: "PreToolUse" });
  assert.equal(output.hookSpecificOutput?.permissionDecision, undefined, JSON.stringify(output));
  assert.equal(readHostWorkResult(execution, "writer-a", ["chats", "status"]).code, 0);
  for (const invalid of [
    { command: `cd '${foreign}' && node .ai/scripts/kit.mjs chats status` },
    { command: "node .ai/scripts/kit.mjs chats status", workdir: foreign }
  ]) {
    const denied = hook(root, "writer-a", "governed_action_gateway", { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: invalid });
    assert.equal(denied.hookSpecificOutput?.permissionDecision, "deny", JSON.stringify(denied));
    assert.equal(readHostWorkResult(foreign, "writer-a", ["chats", "status"]), null);
  }
  for (const invalid of [
    `cd '${execution}' && node .ai/scripts/kit.mjs chats status && touch marker`,
    `cd '${execution}' && node .ai/scripts/kit.mjs chats status; touch marker`,
    `cd '${execution}' && node .ai/scripts/kit.mjs chats status $(touch marker)`
  ]) assert.equal(parseHostWorkInvocation({ event: { cwd: root, tool_name: "Bash", tool_input: { command: invalid } }, originRoot: root, executionRoot: execution }), null);
});

test("C20: read-only chats can inspect coordination and code intelligence without a writable task", t => {
  const root = fixture(t); begin(root, "review-a");
  work(root, "review-a", "REVIEW-A", ["--intent", "review", "--goal", "Read-only review existing app.mjs; do not change files"]);
  const status = hook(root, "review-a", "governed_action_gateway", { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "node .ai/scripts/kit.mjs chats status" } });
  assert.equal(status.hookSpecificOutput?.permissionDecision, undefined, JSON.stringify(status));
  const receipt = readHostWorkResult(root, "review-a", ["chats", "status"]);
  assert.equal(receipt?.code, 0, JSON.stringify(receipt));
  for (const tool_name of ["mcp__codegraph__codegraph_explore", "mcp__cocoindex_code__search"]) {
    const output = hook(root, "review-a", "governed_action_gateway", { hook_event_name: "PreToolUse", tool_name, tool_input: { query: "calculation", projectPath: root } });
    assert.equal(output.hookSpecificOutput?.permissionDecision, undefined, `${tool_name}: ${JSON.stringify(output)}`);
  }
  assert.equal(inspectChatSession({ target: root, adapter: "codex", sessionId: "review-a" }).read_only, true);
  assert.equal(git(root, "status", "--porcelain=v1"), "");
});

test("archived completed chat starts a new independent task after exact terminal delivery cleanup", t => {
  const root = fixture(t); begin(root, "returning-writer");
  const first = work(root, "returning-writer", "ARCHIVED-A").workspace;
  const baselineApp = fs.readFileSync(path.join(first.execution_root, "app.mjs"));
  put(first.execution_root, "app.mjs", app.replace("return 1;", "return 10;"));
  git(first.execution_root, "add", "app.mjs"); git(first.execution_root, "commit", "-qm", "fixture: finish first task");
  const stopped = runChatStop({ target: root, adapter: "codex", event: { cwd: root, session_id: "returning-writer" }, env: {} });
  assert.equal(stopped.status, "PASSED");
  const commit = git(first.execution_root, "rev-parse", "HEAD");
  const unit = { id: "change", task_id: first.task_id, status: "MERGED", head_commit: commit, branch: first.branch, worktree: first.execution_root, chat_session_key: first.session_key, chat_workspace: { origin_root: root, execution_root: first.execution_root, session_key: first.session_key, branch: first.branch } };
  controlMutation(root, (_, append) => append("delivery.unit", { unit }));
  git(root, "worktree", "remove", first.execution_root); git(root, "branch", "-D", first.branch);
  put(root, "staged-user.txt", "keep staged user work\n"); git(root, "add", "staged-user.txt");
  put(root, "README.md", "keep unstaged user notes\n"); put(root, "untracked-user.txt", "keep untracked user work\n");
  const before = git(root, "status", "--porcelain=v1"), staged = git(root, "diff", "--cached", "--binary"), unstaged = git(root, "diff", "--binary");
  const eventsBefore = controlEvents(root, "chat.session").length;
  const current = inspectChatSession({ target: root, adapter: "codex", sessionId: "returning-writer" });
  assert.equal(current.task_id, null); assert.equal(current.archived_task_id, "ARCHIVED-A");
  assert.equal(current.status, "IDLE"); assert.equal(current.tool_observed, false);
  assert.equal(current.workspace, undefined); assert.equal(current.execution_root, undefined);
  assert.equal(controlEvents(root, "chat.session").length, eventsBefore, "read-only projection preserves the completed historical binding");
  assert.equal(controlEvents(root, "chat.session").at(-1).task_id, "ARCHIVED-A");
  const started = runChatLifecycle({ target: root, adapter: "codex", event: { hook_event_name: "SessionStart", session_id: "returning-writer" }, env: {} });
  assert.doesNotMatch(started.hookSpecificOutput.additionalContext, /Resume task ARCHIVED-A/);
  const status = hook(root, "returning-writer", "governed_action_gateway", { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "node .ai/scripts/kit.mjs chats status" } });
  assert.equal(status.hookSpecificOutput?.permissionDecision, undefined, JSON.stringify(status));
  assert.equal(runChatStop({ target: root, adapter: "codex", event: { cwd: root, session_id: "returning-writer" }, env: {} }).status, "NO_TASK", "help after cleanup never loads the deleted task or reports a stale blocker");
  const second = work(root, "returning-writer", "ARCHIVED-B").workspace;
  assert.notEqual(second.execution_root, first.execution_root); assert.notEqual(second.branch, first.branch);
  assert.equal(inspectChatSession({ target: root, adapter: "codex", sessionId: "returning-writer" }).task_id, "ARCHIVED-B");
  assert.deepEqual(fs.readFileSync(path.join(second.execution_root, "app.mjs")), baselineApp, "the next task starts independently from the target branch with its native checkout bytes");
  assert.ok(controlEvents(root, "chat.binding").some(event => event.task_id === "ARCHIVED-A" && event.session_key === first.session_key));
  assert.equal(git(root, "status", "--porcelain=v1"), before); assert.equal(git(root, "diff", "--cached", "--binary"), staged); assert.equal(git(root, "diff", "--binary"), unstaged);
});

test("archived projection rejects missing active tasks, nonterminal delivery and replaced worktree paths", t => {
  const root = fixture(t); begin(root, "missing-writer");
  const workspace = work(root, "missing-writer", "MISSING-A").workspace;
  const session = inspectChatSession({ target: root, adapter: "codex", sessionId: "missing-writer" });
  const commit = git(workspace.execution_root, "rev-parse", "HEAD");
  git(root, "worktree", "remove", workspace.execution_root); git(root, "branch", "-D", workspace.branch);
  const inspect = () => inspectChatSession({ target: root, adapter: "codex", sessionId: "missing-writer" });
  assert.throws(inspect, /ENOENT|workspace|directory/i, "active missing work must not become an idle chat");
  controlMutation(root, (_, append) => append("chat.session", { root, adapter: "codex", session_id: "missing-writer", session_key: workspace.session_key, task_id: workspace.task_id, status: "COMPLETE", tool_observed: true, initial_content: session.initial_content, workspace, execution_root: workspace.execution_root, read_only: false }));
  assert.throws(inspect, /ENOENT|workspace|directory/i, "complete without terminal delivery cannot hide missing work");
  const owner = { origin_root: root, execution_root: workspace.execution_root, session_key: workspace.session_key, branch: workspace.branch };
  const unit = { id: "change", task_id: workspace.task_id, status: "MERGED", head_commit: commit, branch: workspace.branch, worktree: workspace.execution_root, chat_session_key: workspace.session_key, chat_workspace: owner };
  controlMutation(root, (_, append) => append("delivery.unit", { unit: { ...unit, status: "PR_OPEN" } }));
  assert.throws(inspect, /ENOENT|workspace|directory/i);
  controlMutation(root, (_, append) => append("delivery.unit", { unit: { ...unit, chat_workspace: { ...owner, session_key: "0".repeat(64) } } }));
  assert.throws(inspect, /ENOENT|workspace|directory/i, "another owner's terminal delivery cannot archive this chat");
  controlMutation(root, (_, append) => append("delivery.unit", { unit }));
  const resumed = git(root, "commit-tree", git(root, "rev-parse", `${commit}^{tree}`), "-p", commit, "-m", "fixture: resumed task commit");
  git(root, "update-ref", `refs/heads/${workspace.branch}`, resumed);
  assert.throws(inspect, /ENOENT|workspace|directory/i, "new branch history cannot be hidden behind an older terminal delivery");
  assert.equal(git(root, "rev-parse", workspace.branch), resumed);
  git(root, "branch", "-D", workspace.branch);
  fs.symlinkSync(path.join(root, "missing-outside-root"), workspace.execution_root);
  assert.throws(inspect, /ENOENT|workspace|directory|symlink|symbolic/i, "a dangling link is a replacement, not absence");
  fs.unlinkSync(workspace.execution_root);
  put(workspace.execution_root, "user.txt", "preserve replacement directory\n");
  assert.throws(inspect, /workspace|branch|identity|repository/i, "a surviving replacement directory must remain visible for recovery");
  assert.equal(fs.readFileSync(path.join(workspace.execution_root, "user.txt"), "utf8"), "preserve replacement directory\n");
});

test("retirement scans 1000 removed terminal tasks without resurfacing history or losing real work", t => {
  const root = fixture(t); begin(root, "active-writer");
  const created = work(root, "active-writer", "ACTIVE-TASK");
  put(created.workspace.execution_root, "app.mjs", app.replace("return 1;", "return 10;"));
  const base = created.workspace.base_commit;
  const history = Array.from({ length: 1000 }, (_, index) => ({
    ...created.workspace,
    task_id: `HISTORICAL-${index}`,
    session_key: index.toString(16).padStart(64, "0"),
    branch: `hunpeolabs/historical-${index}`,
    execution_root: path.join(root, ".ai-agent-kit/worktrees", `historical-${index}`)
  }));
  controlMutation(root, (_, append) => {
    for (const workspace of history) {
      append("chat.workspace", { task_id: workspace.task_id, session_key: workspace.session_key, workspace });
      append("delivery.unit", { unit: { id: workspace.task_id, task_id: workspace.task_id, status: "MERGED", head_commit: base } });
    }
  });
  assert.deepEqual(activeChatWorkspaces({ target: root }).map(workspace => workspace.task_id), ["ACTIVE-TASK"], "removed task branches and worktrees remain historical even with a large registry");
  const historical = history[0];
  fs.symlinkSync(path.join(root, "missing-user-directory"), historical.execution_root);
  assert.ok(activeChatWorkspaces({ target: root }).some(workspace => workspace.task_id === historical.task_id), "a dangling symlink is an existing replacement, not proof of absent task work");
  fs.unlinkSync(historical.execution_root);
  put(historical.execution_root, "user.txt", "preserve replacement directory\n");
  assert.ok(activeChatWorkspaces({ target: root }).some(workspace => workspace.task_id === historical.task_id), "replacement directories cannot be retired as absent worktrees");
  assert.equal(fs.readFileSync(path.join(historical.execution_root, "user.txt"), "utf8"), "preserve replacement directory\n");
  assert.equal(fs.readFileSync(path.join(created.workspace.execution_root, "app.mjs"), "utf8"), app.replace("return 1;", "return 10;"));
});

test("coordination deadline returns an automatic resumable CLI prerequisite without inspecting sources", () => {
  const session = { root: "/nonexistent-coordination-source", task_id: "TASK-A", workspace: { task_id: "TASK-A" } };
  const report = coordinateChatTask({ session, deadline: Date.now() - 1 });
  assert.equal(report.status, "INSPECTION_REQUIRED");
  assert.equal(report.reason_code, "TIME_BUDGET_EXHAUSTED");
  assert.equal(report.resumable, true);
  assert.equal(report.merge_ready, false);
  assert.equal(report.human_required, false);
  assert.equal(report.repair_required, false);
  assert.match(report.next_action, /node \.ai\/scripts\/kit\.mjs chats coordinate --id TASK-A/);
  assert.deepEqual(report.results, []);
});

test("retirement keeps gitlink tasks active without inspecting submodule filters or dirty state", t => {
  const root = fixture(t);
  git(root, "update-index", "--add", "--cacheinfo", `160000,${git(root, "rev-parse", "HEAD")},nested-source`);
  git(root, "commit", "-qm", "fixture: record nested source gitlink");
  begin(root, "submodule-writer"); const created = work(root, "submodule-writer", "SUBMODULE-TASK");
  assert.equal(git(created.workspace.execution_root, "status", "--porcelain=v1"), "", "ordinary status reports an uninitialized gitlink as clean");
  assert.ok(activeChatWorkspaces({ target: root }).some(workspace => workspace.task_id === "SUBMODULE-TASK"), "uninspected nested source must not be silently retired");
});

test("retirement keeps resumed edits hidden by assume-unchanged or skip-worktree index flags active", t => {
  const root = fixture(t); begin(root, "flagged-writer");
  const created = work(root, "flagged-writer", "FLAGGED-TASK"), execution = created.workspace.execution_root;
  put(execution, "app.mjs", app.replace("return 1;", "return 10;"));
  for (const flag of ["assume-unchanged", "skip-worktree"]) {
    git(execution, "update-index", `--${flag}`, "app.mjs");
    assert.equal(git(execution, "status", "--porcelain=v1"), "", `${flag} hides the task's real source edits from ordinary status`);
    assert.ok(activeChatWorkspaces({ target: root }).some(workspace => workspace.task_id === "FLAGGED-TASK"), `${flag} must not authorize retiring resumed work`);
    git(execution, "update-index", `--no-${flag}`, "app.mjs");
  }
  assert.equal(fs.readFileSync(path.join(execution, "app.mjs"), "utf8"), app.replace("return 1;", "return 10;"));
});

test("retirement keeps raw changes active without executing filters or inheriting foreign Git scope", t => {
  const root = fixture(t);
  put(root, ".gitattributes", "app.mjs -text filter=retirement-fixture\n");
  git(root, "add", ".gitattributes"); git(root, "commit", "-qm", "fixture: configure filtered source path");
  const quote = value => `'${value.replaceAll("'", "'\\''")}'`;
  const program = `require("node:fs").writeFileSync(".ai-agent-kit/retirement-filter-ran.txt","ran");process.stdout.write(${JSON.stringify(app)});`;
  git(root, "config", "filter.retirement-fixture.clean", `${quote(process.execPath)} -e ${quote(program)}`);
  begin(root, "filtered-writer"); const created = work(root, "filtered-writer", "FILTERED-TASK");
  const execution = created.workspace.execution_root;
  put(execution, "app.mjs", app.replace("return 1;", "return 9;"));
  const marker = path.join(execution, ".ai-agent-kit/retirement-filter-ran.txt");
  assert.equal(git(execution, "status", "--porcelain=v1", "--", "app.mjs"), "", "the fixture's clean filter masks real raw source changes");
  assert.equal(fs.existsSync(marker), true, "ordinary Git status actually executes the configured filter");
  fs.unlinkSync(marker);
  assert.ok(activeChatWorkspaces({ target: root }).some(workspace => workspace.task_id === "FILTERED-TASK"));
  assert.equal(fs.existsSync(marker), false, "retirement inspection must not execute the filter");
  controlMutation(root, (_, append) => append("delivery.unit", { unit: { id: "change", task_id: "FILTERED-TASK", status: "MERGED", head_commit: git(execution, "rev-parse", "HEAD") } }));
  const previous = { directory: process.env.GIT_DIR, index: process.env.GIT_INDEX_FILE };
  process.env.GIT_DIR = path.join(root, "foreign-git-scope");
  process.env.GIT_INDEX_FILE = path.join(root, "foreign-index");
  try {
    assert.ok(activeChatWorkspaces({ target: root }).some(workspace => workspace.task_id === "FILTERED-TASK"), "a terminal MR cannot hide resumed raw changes");
    assert.equal(process.env.GIT_DIR, path.join(root, "foreign-git-scope"));
    assert.equal(process.env.GIT_INDEX_FILE, path.join(root, "foreign-index"));
    assert.equal(fs.existsSync(marker), false);
  } finally {
    if (previous.directory == null) delete process.env.GIT_DIR; else process.env.GIT_DIR = previous.directory;
    if (previous.index == null) delete process.env.GIT_INDEX_FILE; else process.env.GIT_INDEX_FILE = previous.index;
  }
  assert.equal(fs.readFileSync(path.join(execution, "app.mjs"), "utf8"), app.replace("return 1;", "return 9;"));
});
