import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { syncChatGroup } from "../src/chat-group-sync.mjs";
import { syncChatChanges } from "../src/chat-sync.mjs";
import { prepareChatWorkspace } from "../src/chat-workspace.mjs";
import { createTask } from "../src/governed-runtime.mjs";
import { deliveryDigest } from "../src/delivery-evidence.mjs";
import { installVerificationPolicy } from "../src/verification.mjs";
import { controlEvents } from "../src/managed-control.mjs";

const git = (root, ...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" }).trim();
const code = (a = 0, b = 0, c = 0) => ["first", "second", "third"].map((name, index) => `export function ${name}() { return ${[a, b, c][index]}; }`).join("\n".repeat(12)) + "\n";
function fixture(t, maximum = 3) {
  const target = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "aak-chat-group-")));
  t.after(() => fs.rmSync(target, { recursive: true, force: true }));
  git(target, "init", "-q"); git(target, "config", "user.name", "Group fixture"); git(target, "config", "user.email", "group@example.invalid");
  git(target, "config", "core.autocrlf", "true");
  fs.writeFileSync(path.join(target, ".gitignore"), ".ai-agent-kit/\n.ai/\n");
  fs.writeFileSync(path.join(target, "app.mjs"), code());
  fs.writeFileSync(path.join(target, "check.mjs"), `import {first,second,third} from './app.mjs'; if(first()+second()+third()>${maximum})process.exit(1);\n`);
  git(target, "add", "."); git(target, "commit", "-qm", "base");
  fs.mkdirSync(path.join(target, ".ai"));
  fs.writeFileSync(path.join(target, ".ai/verification.json"), JSON.stringify({ schema_version: 1, review_required: false, checks: [{ id: "group-behavior", kind: "test", command: process.execPath, args: ["check.mjs"], parser: "exit", required: true, commit: true, timeout_ms: 5000, tool_version: process.version }] }));
  installVerificationPolicy({ target });
  const workspaces = ["FIRST", "SECOND", "THIRD"].map((id, index) => {
    const workspace = prepareChatWorkspace({ target, id, sessionKey: deliveryDigest({ session: id }) });
    createTask({ target: workspace.execution_root, id, goal: `Change ${id.toLowerCase()} function`, acceptanceCriteria: [`${id.toLowerCase()} equals 1`], orchestrate: false });
    fs.writeFileSync(path.join(workspace.execution_root, "app.mjs"), code(...[0, 0, 0].map((_, position) => Number(position === index))));
    return workspace;
  });
  return { target, workspaces };
}
function sourceState({ target, workspaces }) {
  return { refs: git(target, "show-ref"), tasks: workspaces.map(workspace => ({ head: git(workspace.execution_root, "rev-parse", "HEAD"), staged: git(workspace.execution_root, "diff", "--cached", "--binary"), diff: git(workspace.execution_root, "diff", "--binary", "HEAD") })) };
}

test("three-task aggregate rejects behavior that every real pair check accepts", t => {
  const options = fixture(t, 2), before = sourceState(options);
  for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) {
    const pair = syncChatChanges({ target: options.target, left: options.workspaces[a], right: options.workspaces[b] });
    assert.equal(pair.status, "SYNCED", JSON.stringify(pair.local_checks));
  }
  const prior = controlEvents(options.target, "verification.run").length;
  const result = syncChatGroup(options);
  assert.equal(result.status, "CHECKS_FAILED", JSON.stringify(result.local_checks));
  assert.equal(result.local_checks.checks[0].status, "FAILED");
  assert.equal(result.workspaces_count, 3);
  assert.deepEqual(result.stages.map(stage => stage.status), ["PREPARED", "CHECKS_FAILED"]);
  assert.equal(controlEvents(options.target, "verification.run").length, prior + 1, "only the final full candidate executes configured checks");
  assert.deepEqual(sourceState(options), before);
  assert.equal(result.human_required, false);
});

test("full aggregate checks once, contains every task acceptance and preserves independent refs", t => {
  const options = fixture(t), before = sourceState(options);
  const result = syncChatGroup(options);
  assert.equal(result.status, "SYNCED", JSON.stringify(result.local_checks));
  assert.deepEqual(result.stages.map(stage => stage.status), ["PREPARED", "SYNCED"]);
  assert.equal(controlEvents(options.target, "verification.run").length, 1);
  assert.equal(result.source_snapshots.length, 3);
  assert.equal(git(result.preview_root, "branch", "--show-current"), "");
  assert.equal(git(result.preview_root, "show", "HEAD:app.mjs"), code(1, 1, 1).trim(), "the exact merged Git tree contains every task's behavior under native checkout EOL policy");
  assert.equal(git(result.preview_root, "status", "--porcelain=v1"), "", "the combined preview remains Git-clean after exact pinned-byte restoration");
  assert.deepEqual(fs.readFileSync(path.join(result.preview_root, "check.mjs")), fs.readFileSync(path.join(options.target, "check.mjs")));
  const task = JSON.parse(fs.readFileSync(path.join(result.preview_root, `.ai-agent-kit/runtime/tasks/${result.verification_task_id}.json`), "utf8"));
  assert.deepEqual(task.acceptance_criteria, ["first equals 1", "second equals 1", "third equals 1"]);
  assert.deepEqual(sourceState(options), before);
  assert.equal(syncChatGroup(options).cached, true);
  assert.equal(controlEvents(options.target, "verification.run").length, 1);
});

test("aggregate coordination reuses its origin preview when resumed from an owned chat branch", t => {
  const options = fixture(t);
  for (const workspace of options.workspaces) {
    git(workspace.execution_root, "add", "app.mjs"); git(workspace.execution_root, "commit", "-qm", `change ${workspace.task_id}`);
  }
  const first = syncChatGroup(options);
  assert.equal(first.status, "SYNCED", JSON.stringify(first.local_checks));
  const current = syncChatGroup({ ...options, target: options.workspaces[1].execution_root });
  assert.equal(current.status, "SYNCED", JSON.stringify(current.local_checks));
  assert.equal(current.preview_root, first.preview_root); assert.equal(current.cached, true);
  assert.deepEqual(current.source_snapshots, first.source_snapshots);
  assert.equal(controlEvents(options.target, "verification.run").length, 1);
});

for (const change of ["source", "requirements"]) test(`original ${change} drift hidden behind an intermediate preview invalidates final checks`, t => {
  const options = fixture(t); let changed = false;
  const result = syncChatGroup({ ...options, onProgress(event) {
    if (changed || event.status !== "RUNNING") return;
    changed = true;
    const original = options.workspaces[0];
    if (change === "source") fs.writeFileSync(path.join(original.execution_root, "app.mjs"), code(2, 0, 0));
    else {
      const file = path.join(original.execution_root, ".ai-agent-kit/runtime/tasks/FIRST.json");
      const task = JSON.parse(fs.readFileSync(file, "utf8")); task.acceptance_criteria.push("New original requirement"); fs.writeFileSync(file, JSON.stringify(task));
    }
  } });
  assert.equal(changed, true);
  assert.equal(result.status, "STALE");
  assert.equal(result.local_checks.status, "STALE");
  assert.equal(result.human_required, false);
});

test("prepare-only sync never claims passing verification and raw preview checkout bypasses smudge filters", t => {
  const options = fixture(t), [left, right] = options.workspaces;
  // Configure after the ordinary task checkouts: immutable raw preview trees
  // must not run custom filters or alter their already materialized bytes.
  git(options.target, "config", "filter.fixture.smudge", "sh -c 'touch filter-ran.txt; cat'");
  git(options.target, "config", "filter.fixture.clean", "sh -c 'touch filter-ran.txt; cat'");
  for (const workspace of options.workspaces) fs.writeFileSync(path.join(workspace.execution_root, ".gitattributes"), "app.mjs filter=fixture\n");
  const previous = process.env.GIT_INDEX_FILE;
  process.env.GIT_INDEX_FILE = path.join(options.target, ".ai-agent-kit", "foreign-index");
  try {
    const result = syncChatChanges({ target: options.target, left, right, prepareOnly: true });
    assert.equal(result.status, "PREPARED", JSON.stringify(result.local_checks));
    assert.equal(result.local_checks.status, "NOT_RUN");
    assert.equal(controlEvents(options.target, "verification.run").length, 0);
    assert.equal(fs.existsSync(path.join(result.preview_root, "filter-ran.txt")), false);
    assert.equal(fs.existsSync(path.join(left.execution_root, "filter-ran.txt")), false);
    assert.equal(process.env.GIT_INDEX_FILE, path.join(options.target, ".ai-agent-kit", "foreign-index"), "host Git environment is restored");
  } finally { if (previous == null) delete process.env.GIT_INDEX_FILE; else process.env.GIT_INDEX_FILE = previous; }
});
