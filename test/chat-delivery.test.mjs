import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { prepareChatWorkspace } from "../src/chat-workspace.mjs";
import { prepareChatDelivery } from "../src/chat-delivery.mjs";
import { createTask } from "../src/governed-runtime.mjs";
import { readDeliveryJson, writeDeliveryJson } from "../src/delivery-evidence.mjs";
import { installVerificationPolicy, runVerification, verificationDecision } from "../src/verification.mjs";
import { authorizeDelivery, deliverUnit, planDeliveryUnits, githubDeliveryProvider } from "../src/delivery-units.mjs";
import { controlEvents, controlMutation } from "../src/managed-control.mjs";
import { startChatSession, bindChatTask, updateChatSession } from "../src/chat-session.mjs";

const git = (root, ...args) => execFileSync("git", ["--no-optional-locks", ...args], { cwd: root, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
const original = "export function first() {\n  return 1;\n}\n\n// Keep review contexts separate.\n// Both functions share the module.\n// Each task owns a different behavior.\n\nexport function second() {\n  return 2;\n}\n";
function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "aak-chat-delivery-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, "init", "-q", "-b", "dev"); git(root, "config", "user.name", "Fixture"); git(root, "config", "user.email", "fixture@invalid.local");
  git(root, "config", "core.autocrlf", "true");
  fs.mkdirSync(path.join(root, ".ai")); fs.writeFileSync(path.join(root, ".gitignore"), ".ai-agent-kit/\n");
  fs.writeFileSync(path.join(root, "app.mjs"), original);
  fs.writeFileSync(path.join(root, "check.mjs"), "import assert from 'node:assert/strict';import {first,second} from './app.mjs';assert.ok(first()>0);assert.ok(second()>0);assert.equal(Number.isInteger(first()),true);assert.equal(Number.isInteger(second()),true);\n");
  fs.writeFileSync(path.join(root, ".ai/verification.json"), JSON.stringify({ schema_version: 1, review_required: false, checks: [{ id: "behavior", kind: "test", command: process.execPath, args: ["check.mjs"], parser: "exit", timeout_ms: 5000, tool_version: process.version, required: true, commit: true }] }));
  git(root, "add", "."); git(root, "commit", "-qm", "fixture"); installVerificationPolicy({ target: root });
  return root;
}
function task(root, id, before = "return 1", after = "return 10", verify = true) {
  createTask({ target: root, id, goal: `Implement ${id} behavior`, acceptanceCriteria: [`${id} behavior works with other module behavior`], orchestrate: false });
  const session = startChatSession({ target: root, adapter: "codex", sessionId: id });
  const workspace = prepareChatWorkspace({ target: root, id, sessionKey: session.session_key });
  writeDeliveryJson(workspace.execution_root, `.ai-agent-kit/runtime/tasks/${id}.json`, readDeliveryJson(root, `.ai-agent-kit/runtime/tasks/${id}.json`));
  bindChatTask({ target: root, id, session, workspace });
  const file = path.join(workspace.execution_root, "app.mjs"); fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(before, after));
  git(workspace.execution_root, "add", "app.mjs"); git(workspace.execution_root, "commit", "-qm", `feat: task ${id}`);
  if (verify) assert.equal(runVerification({ target: workspace.execution_root, id }).status, "PASSED");
  return workspace;
}
function mockProvider() {
  const remote = new Map(), requests = new Map(), calls = [];
  return { calls, requests,
    reconcile(unit) { calls.push(["reconcile", unit.task_id, unit.branch]); return requests.get(unit.branch) ?? null; },
    remoteHead(unit) { calls.push(["remote-head", unit.task_id, unit.branch]); return remote.get(unit.branch) ?? null; },
    push(unit) { calls.push(["push", unit.task_id, unit.branch]); remote.set(unit.branch, unit.head_commit); },
    createDraft(unit, body) {
      calls.push(["draft-pr", unit.task_id, unit.branch]); const number = requests.size + 1;
      const pr = { number, url: `https://github.com/example/repo/pull/${number}`, state: "OPEN", isDraft: true, body, baseRefName: unit.base_ref, headRefOid: unit.head_commit };
      requests.set(unit.branch, pr); return pr;
    },
    ci(unit) { return { status: "PASSED", head_commit: unit.head_commit }; }
  };
}

test("same-file independent chats adopt and publish two distinct task branches and draft MRs", async t => {
  const root = fixture(t), a = task(root, "A"), b = task(root, "B", "return 2", "return 20");
  const before = git(root, "status", "--porcelain=v1");
  const adopted = [a, b].map(workspace => prepareChatDelivery({ target: root, id: workspace.task_id }));
  assert.deepEqual(adopted.map(result => result.unit.files), [["app.mjs"], ["app.mjs"]]);
  assert.deepEqual(adopted.map(result => result.unit.branch), [a.branch, b.branch]);
  assert.ok(adopted.every(result => result.remote_mutated === false && result.unit_id === "change"));
  assert.equal(controlEvents(root, "delivery.authorization").length, 0);
  assert.equal(git(root, "status", "--porcelain=v1"), before);
  const provider = mockProvider();
  for (const workspace of [a, b]) {
    const local = await deliverUnit({ target: workspace.execution_root, id: workspace.task_id, unitId: "change", provider });
    assert.equal(local.status, "LOCAL_READY");
  }
  assert.deepEqual(provider.calls, []);
  for (const workspace of [a, b]) {
    authorizeDelivery({ target: workspace.execution_root, id: workspace.task_id, unitIds: ["change"], repository: "example/repo", operations: ["push", "draft-pr"], confirm: true });
    const result = await deliverUnit({ target: workspace.execution_root, id: workspace.task_id, unitId: "change", provider });
    assert.equal(result.status, "PR_OPEN", JSON.stringify(result)); assert.equal(result.merge_authorized, false); assert.equal(result.publish_authorized, false); assert.equal(result.deploy_authorized, false);
  }
  assert.equal(provider.requests.size, 2);
  assert.deepEqual([...provider.requests.values()].map(pr => pr.baseRefName), ["dev", "dev"]);
  assert.match([...provider.requests.values()][0].body, /aak-unit:A\/change/); assert.match([...provider.requests.values()][1].body, /aak-unit:B\/change/);
  assert.deepEqual(provider.calls.filter(call => call[0] === "push").map(call => call[2]), [a.branch, b.branch]);
  assert.ok(controlEvents(root, "chat.sync.ready").length > 0, "same-file independent changes still require real combined validation");
  assert.match(git(a.execution_root, "diff", "dev..HEAD"), /return 10/); assert.doesNotMatch(git(a.execution_root, "diff", "dev..HEAD"), /return 20/);
  assert.match(git(b.execution_root, "diff", "dev..HEAD"), /return 20/); assert.doesNotMatch(git(b.execution_root, "diff", "dev..HEAD"), /return 10/);
});

test("delivery adoption is idempotent and preserves scoped authorization", t => {
  const root = fixture(t), a = task(root, "A"); const first = prepareChatDelivery({ target: root, id: "A" });
  authorizeDelivery({ target: a.execution_root, id: "A", unitIds: ["change"], repository: "example/repo", operations: ["push", "draft-pr"], confirm: true });
  const before = controlEvents(root, "delivery.authorization");
  const again = prepareChatDelivery({ target: a.execution_root, id: "A" });
  assert.deepEqual(again.unit, first.unit); assert.equal(controlEvents(root, "delivery.unit").length, 1);
  assert.deepEqual(controlEvents(root, "delivery.authorization"), before);
  assert.equal(again.next.authorize.target, a.execution_root); assert.ok(again.next.publish.args.includes("change"));
});

test("stacked child cannot adopt parent as MR base until parent commits are actual ancestors", t => {
  const root = fixture(t), a = task(root, "A"), b = task(root, "B", "return 2", "return 20");
  assert.throws(() => prepareChatDelivery({ target: root, id: "B", base: a.branch }), /Git inspection failed/);
  assert.equal(controlEvents(root, "delivery.unit").length, 0);
  git(b.execution_root, "rebase", a.branch);
  runVerification({ target: b.execution_root, id: "B" });
  assert.throws(() => prepareChatDelivery({ target: root, id: "B" }), /only its own changes/);
  const adopted = prepareChatDelivery({ target: root, id: "B", base: a.branch });
  assert.equal(adopted.unit.base_ref, a.branch); assert.equal(adopted.unit.base_commit, git(a.execution_root, "rev-parse", "HEAD"));
  const ownDiff = git(b.execution_root, "diff", `${a.branch}..HEAD`);
  assert.match(ownDiff, /return 20/); assert.doesNotMatch(ownDiff, /return 10/);
});

test("advanced peer history stays out of a child's default MR while its original parent remains deliverable", t => {
  const root = fixture(t), a = task(root, "A"), b = task(root, "B", "return 2", "return 20");
  git(b.execution_root, "rebase", a.branch);
  fs.writeFileSync(path.join(a.execution_root, "later.mjs"), "export const later = true;\n"); git(a.execution_root, "add", "later.mjs"); git(a.execution_root, "commit", "-qm", "feat: advance parent");
  for (const workspace of [a, b]) assert.equal(runVerification({ target: workspace.execution_root, id: workspace.task_id }).status, "PASSED");
  assert.throws(() => prepareChatDelivery({ target: root, id: "B" }), /only its own changes/);
  assert.equal(controlEvents(root, "delivery.unit").length, 0);
  assert.equal(prepareChatDelivery({ target: root, id: "A" }).status, "LOCAL_READY", "the original parent does not inherit its child's ownership");
  git(b.execution_root, "rebase", a.branch); assert.equal(runVerification({ target: b.execution_root, id: "B" }).status, "PASSED");
  const prepared = prepareChatDelivery({ target: root, id: "B", base: a.branch });
  assert.equal(prepared.unit.base_ref, a.branch); assert.deepEqual(prepared.unit.files, ["app.mjs"]);
  const diff = git(b.execution_root, "diff", `${a.branch}..HEAD`);
  assert.match(diff, /return 20/); assert.doesNotMatch(diff, /return 10|later/);
});

test("inherited advanced peer history blocks a previously authorized child's every provider call", async t => {
  const root = fixture(t), a = task(root, "A"), b = task(root, "B", "return 2", "return 20");
  prepareChatDelivery({ target: root, id: "B" });
  authorizeDelivery({ target: b.execution_root, id: "B", unitIds: ["change"], repository: "example/repo", operations: ["push", "draft-pr"], confirm: true });
  git(b.execution_root, "rebase", a.branch);
  fs.writeFileSync(path.join(a.execution_root, "later.mjs"), "export const later = true;\n"); git(a.execution_root, "add", "later.mjs"); git(a.execution_root, "commit", "-qm", "feat: advance parent");
  assert.equal(runVerification({ target: b.execution_root, id: "B" }).status, "PASSED");
  const provider = mockProvider();
  const result = await deliverUnit({ target: b.execution_root, id: "B", unitId: "change", provider });
  assert.equal(result.status, "BLOCKED"); assert.equal(result.human_required, false); assert.deepEqual(provider.calls, []);
  assert.match(result.blockers.join("; "), /only its own changes/);
});

test("a deleted closed peer branch cannot hide inherited peer changes from delivery", async t => {
  const root = fixture(t), a = task(root, "A"), b = task(root, "B", "return 2", "return 20");
  const parent = prepareChatDelivery({ target: root, id: "A" }).unit;
  prepareChatDelivery({ target: root, id: "B" });
  authorizeDelivery({ target: b.execution_root, id: "B", unitIds: ["change"], repository: "example/repo", operations: ["push", "draft-pr"], confirm: true });
  git(b.execution_root, "rebase", a.branch); assert.equal(runVerification({ target: b.execution_root, id: "B" }).status, "PASSED");
  controlMutation(root, (_, append) => append("delivery.unit", { task_id: "A", unit: { ...parent, status: "CLOSED", head_commit: parent.prepared_commit } }));
  git(root, "worktree", "remove", a.execution_root); git(root, "branch", "-D", a.branch);
  assert.throws(() => prepareChatDelivery({ target: root, id: "B" }), /ownership is unavailable/);
  const provider = mockProvider();
  const result = await deliverUnit({ target: b.execution_root, id: "B", unitId: "change", provider });
  assert.equal(result.status, "BLOCKED"); assert.equal(result.human_required, false); assert.deepEqual(provider.calls, []);
  assert.match(result.blockers.join("; "), /ownership is unavailable/);
});

test("a branch reset to the peer's old tip cannot publish a duplicate peer MR", async t => {
  const root = fixture(t), a = task(root, "A"), b = task(root, "B", "return 2", "return 20");
  prepareChatDelivery({ target: root, id: "B" });
  authorizeDelivery({ target: b.execution_root, id: "B", unitIds: ["change"], repository: "example/repo", operations: ["push", "draft-pr"], confirm: true });
  git(b.execution_root, "reset", "--hard", a.branch);
  fs.writeFileSync(path.join(a.execution_root, "later.mjs"), "export const later = true;\n"); git(a.execution_root, "add", "later.mjs"); git(a.execution_root, "commit", "-qm", "feat: advance original parent");
  for (const workspace of [a, b]) assert.equal(runVerification({ target: workspace.execution_root, id: workspace.task_id }).status, "PASSED");
  assert.throws(() => prepareChatDelivery({ target: root, id: "B" }), /only its own changes/);
  const provider = mockProvider();
  const result = await deliverUnit({ target: b.execution_root, id: "B", unitId: "change", provider });
  assert.equal(result.status, "BLOCKED"); assert.deepEqual(provider.calls, []);
  assert.equal(prepareChatDelivery({ target: root, id: "A" }).status, "LOCAL_READY", "the original author remains deliverable even though the peer reset to its old tip");
});

test("an original parent remains deliverable after its closed child branch and reflog are deleted", async t => {
  const root = fixture(t), a = task(root, "A"), b = task(root, "B", "return 2", "return 20");
  git(b.execution_root, "rebase", a.branch); assert.equal(runVerification({ target: b.execution_root, id: "B" }).status, "PASSED");
  const child = prepareChatDelivery({ target: root, id: "B", base: a.branch }).unit;
  controlMutation(root, (_, append) => append("delivery.unit", { task_id: "B", unit: { ...child, status: "CLOSED", head_commit: child.prepared_commit } }));
  git(root, "worktree", "remove", b.execution_root); git(root, "branch", "-D", b.branch);
  fs.writeFileSync(path.join(a.execution_root, "later.mjs"), "export const later = true;\n"); git(a.execution_root, "add", "later.mjs"); git(a.execution_root, "commit", "-qm", "feat: advance original parent");
  assert.equal(runVerification({ target: a.execution_root, id: "A" }).status, "PASSED");
  assert.equal(prepareChatDelivery({ target: root, id: "A" }).status, "LOCAL_READY");
  authorizeDelivery({ target: a.execution_root, id: "A", unitIds: ["change"], repository: "example/repo", operations: ["push", "draft-pr"], confirm: true });
  const provider = mockProvider();
  const result = await deliverUnit({ target: a.execution_root, id: "A", unitId: "change", provider });
  assert.equal(result.status, "PR_OPEN"); assert.equal(provider.requests.size, 1);
  assert.doesNotMatch(git(a.execution_root, "diff", "dev..HEAD"), /return 20/);
});

test("dirty, unverified and stale task evidence is rejected before adopting any remote unit", t => {
  const root = fixture(t), a = task(root, "A", "return 1", "return 10", false);
  assert.throws(() => prepareChatDelivery({ target: root, id: "A" }), /current passing task verification/);
  runVerification({ target: a.execution_root, id: "A" });
  fs.writeFileSync(path.join(a.execution_root, "keep.txt"), "do not hide this untracked work");
  assert.throws(() => prepareChatDelivery({ target: root, id: "A" }), /clean task worktree/);
  assert.equal(fs.readFileSync(path.join(a.execution_root, "keep.txt"), "utf8"), "do not hide this untracked work"); fs.unlinkSync(path.join(a.execution_root, "keep.txt"));
  fs.appendFileSync(path.join(a.execution_root, "app.mjs"), "// committed after verification\n"); git(a.execution_root, "add", "app.mjs"); git(a.execution_root, "commit", "-qm", "fix: later change");
  assert.notEqual(verificationDecision({ target: a.execution_root, id: "A" }).status, "PASSED");
  assert.throws(() => prepareChatDelivery({ target: root, id: "A" }), /current passing task verification/);
  assert.equal(controlEvents(root, "delivery.unit").length, 0);
});

test("stale verification after adoption prevents every provider call including reconciliation", async t => {
  const root = fixture(t), a = task(root, "A"); prepareChatDelivery({ target: root, id: "A" });
  authorizeDelivery({ target: a.execution_root, id: "A", unitIds: ["change"], repository: "example/repo", operations: ["push", "draft-pr"], confirm: true });
  fs.appendFileSync(path.join(a.execution_root, "app.mjs"), "// later unverified change\n"); git(a.execution_root, "add", "app.mjs"); git(a.execution_root, "commit", "-qm", "fix: stale candidate");
  const provider = mockProvider();
  const result = await deliverUnit({ target: a.execution_root, id: "A", unitId: "change", provider });
  assert.equal(result.status, "BLOCKED"); assert.equal(result.remote_mutated, false); assert.deepEqual(provider.calls, []);
});

test("foreign tasks, branch drift and symlink files never become chat delivery units", t => {
  const root = fixture(t), foreign = fixture(t), a = task(root, "A");
  assert.throws(() => prepareChatDelivery({ target: foreign, id: "A" }), /recorded workspace/);
  git(a.execution_root, "switch", "-c", "foreign-branch");
  assert.throws(() => prepareChatDelivery({ target: root, id: "A" }), /branch or Git identity/);
  git(a.execution_root, "switch", a.branch);
  fs.symlinkSync("app.mjs", path.join(a.execution_root, "linked.mjs")); git(a.execution_root, "add", "linked.mjs"); git(a.execution_root, "commit", "-qm", "test: symlink");
  assert.throws(() => prepareChatDelivery({ target: root, id: "A" }), /symbolic links|Symlink/);
  assert.equal(controlEvents(root, "delivery.unit").length, 0);
});

test("existing delivery units and requirements are preserved rather than silently replaced", t => {
  const root = fixture(t), a = task(root, "A");
  planDeliveryUnits({ target: a.execution_root, id: "A", base: "dev", units: [{ id: "existing", purpose: "Existing work", scope: "Existing scope", files: ["app.mjs"], acceptance: ["Existing acceptance"], verification: ["Pinned behavior"], risk: "Scoped change", recovery: "Revert commits" }] });
  const before = controlEvents(root, "delivery.unit");
  assert.throws(() => prepareChatDelivery({ target: root, id: "A" }), /different delivery plan/);
  assert.deepEqual(controlEvents(root, "delivery.unit"), before);
});

test("adopted scope and pinned requirements cannot silently grow", t => {
  const root = fixture(t), a = task(root, "A"); prepareChatDelivery({ target: root, id: "A" });
  fs.writeFileSync(path.join(a.execution_root, "extra.mjs"), "export const extra = 1;\n"); git(a.execution_root, "add", "extra.mjs"); git(a.execution_root, "commit", "-qm", "feat: extra file"); runVerification({ target: a.execution_root, id: "A" });
  assert.throws(() => prepareChatDelivery({ target: root, id: "A" }), /scope, base or requirements changed/);
  assert.deepEqual(controlEvents(root, "delivery.unit").at(-1).unit.files, ["app.mjs"]);
});

test("a newly conflicting peer prevents all remote calls and asks for automatic repair", async t => {
  const root = fixture(t), a = task(root, "A"); prepareChatDelivery({ target: root, id: "A" });
  authorizeDelivery({ target: a.execution_root, id: "A", unitIds: ["change"], repository: "example/repo", operations: ["push", "draft-pr"], confirm: true });
  task(root, "B", "return 1", "return 30");
  const provider = mockProvider();
  const result = await deliverUnit({ target: a.execution_root, id: "A", unitId: "change", provider });
  assert.equal(result.status, "BLOCKED"); assert.equal(result.human_required, false);
  assert.equal(result.coordination.merge_ready, false); assert.match(result.next_action, /Repair|repair/);
  assert.deepEqual(provider.calls, []);
});

test("a completed task remains deliverable after its conversation starts another task", async t => {
  const root = fixture(t), a = task(root, "A");
  updateChatSession({ target: root, adapter: "codex", sessionId: "A", action: "complete" });
  createTask({ target: root, id: "B", goal: "Implement B behavior", acceptanceCriteria: ["B behavior works"], orchestrate: false });
  const session = startChatSession({ target: root, adapter: "codex", sessionId: "A" });
  const b = prepareChatWorkspace({ target: root, id: "B", sessionKey: session.session_key });
  writeDeliveryJson(b.execution_root, ".ai-agent-kit/runtime/tasks/B.json", readDeliveryJson(root, ".ai-agent-kit/runtime/tasks/B.json"));
  bindChatTask({ target: root, id: "B", session, workspace: b });
  const prepared = prepareChatDelivery({ target: root, id: "A" });
  assert.equal(prepared.unit.branch, a.branch); assert.equal(prepared.unit.task_id, "A");
  const provider = mockProvider();
  authorizeDelivery({ target: a.execution_root, id: "A", unitIds: ["change"], repository: "example/repo", operations: ["push", "draft-pr"], confirm: true });
  const result = await deliverUnit({ target: a.execution_root, id: "A", unitId: "change", provider });
  assert.equal(result.status, "PR_OPEN"); assert.equal(provider.requests.size, 1);
});

test("GitHub delivery pushes the verified commit even if its local branch later advances", { skip: process.platform === "win32" }, t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-pinned-chat-push-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const log = path.join(root, "git-args.json"), executable = path.join(root, "git");
  fs.writeFileSync(executable, `#!${process.execPath}\nconst fs=require('node:fs');const args=process.argv.slice(2);if(args[0]==='remote'){process.stdout.write('https://github.com/example/repo.git\\n');}else if(args[0]==='push'){fs.writeFileSync(${JSON.stringify(log)},JSON.stringify(args));}else{process.exit(2);}\n`, { mode: 0o755 });
  const previousPath = process.env.PATH; process.env.PATH = `${root}${path.delimiter}${previousPath ?? ""}`;
  t.after(() => { process.env.PATH = previousPath; });
  const verified = "a".repeat(40), laterUnverified = "b".repeat(40);
  const provider = githubDeliveryProvider({ target: root, repository: "example/repo" });
  provider.push({ branch: "hunpeolabs/chat-A", head_commit: verified, later_branch_head: laterUnverified });
  assert.deepEqual(JSON.parse(fs.readFileSync(log, "utf8")), ["push", "origin", `${verified}:refs/heads/hunpeolabs/chat-A`]);
  assert.throws(() => provider.push({ branch: "hunpeolabs/chat-A", head_commit: "--receive-pack=unsafe" }), /exact verified commit/);
});
