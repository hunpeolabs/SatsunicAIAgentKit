import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { prepareChatWorkspace, inspectChatWorkspaces, validateChatWorkspace, relocateChatTask, restorePinnedVerificationEol } from "../src/chat-workspace.mjs";
import { deliveryDigest } from "../src/delivery-evidence.mjs";
import { installVerificationPolicy, loadVerificationPolicy } from "../src/verification.mjs";

const moduleUrl = pathToFileURL(path.resolve("src/chat-workspace.mjs")).href;
const git = (root, ...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
function fixture(t, commit = true) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "aak-chat-workspace-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, "init", "-q");
  git(root, "config", "user.name", "Workspace fixture");
  git(root, "config", "user.email", "fixture@example.test");
  fs.writeFileSync(path.join(root, ".gitignore"), ".ai-agent-kit/\n.ai/\n.agents/\n");
  fs.writeFileSync(path.join(root, "app.mjs"), "export function first() { return 1; }\nexport function second() { return 2; }\n");
  if (commit) { git(root, "add", "."); git(root, "commit", "-qm", "fixture"); }
  return root;
}
const key = name => deliveryDigest({ session: name });
const prepare = (root, id = "A", session = id) => prepareChatWorkspace({ target: root, id, sessionKey: key(session) });

test("concurrent chats edit the same file on independent branches with separate MR diffs", t => {
  const root = fixture(t), a = prepare(root, "A"), b = prepare(root, "B");
  fs.writeFileSync(path.join(a.execution_root, "app.mjs"), "export function first() { return 10; }\nexport function second() { return 2; }\n");
  fs.writeFileSync(path.join(b.execution_root, "app.mjs"), "export function first() { return 1; }\nexport function second() { return 20; }\n");
  for (const workspace of [a, b]) { git(workspace.execution_root, "add", "app.mjs"); git(workspace.execution_root, "commit", "-qm", workspace.task_id); }
  const diffA = git(a.execution_root, "diff", `${a.base_commit}..HEAD`, "--", "app.mjs");
  const diffB = git(b.execution_root, "diff", `${b.base_commit}..HEAD`, "--", "app.mjs");
  assert.match(diffA, /return 10/); assert.doesNotMatch(diffA, /return 20/);
  assert.match(diffB, /return 20/); assert.doesNotMatch(diffB, /return 10/);
  assert.equal(fs.readFileSync(path.join(root, "app.mjs"), "utf8").includes("return 10"), false);
  assert.equal(validateChatWorkspace({ target: root, workspace: a }).branch, a.branch);
  assert.equal(inspectChatWorkspaces({ target: root }).length, 2);
});

test("worktree creation preserves staged, unstaged and untracked origin work", t => {
  const root = fixture(t);
  fs.appendFileSync(path.join(root, "app.mjs"), "// staged WIP\n"); git(root, "add", "app.mjs");
  fs.appendFileSync(path.join(root, "app.mjs"), "// unstaged WIP\n");
  fs.writeFileSync(path.join(root, "draft.txt"), "user draft");
  const before = { staged: git(root, "diff", "--cached", "--binary"), diff: git(root, "diff", "--binary"), status: git(root, "status", "--porcelain=v1"), content: fs.readFileSync(path.join(root, "app.mjs"), "utf8") };
  const workspace = prepare(root);
  assert.equal(workspace.dirty_origin, true);
  assert.deepEqual({ staged: git(root, "diff", "--cached", "--binary"), diff: git(root, "diff", "--binary"), status: git(root, "status", "--porcelain=v1"), content: fs.readFileSync(path.join(root, "app.mjs"), "utf8") }, before);
  assert.equal(fs.existsSync(path.join(workspace.execution_root, "draft.txt")), false);
  assert.doesNotMatch(fs.readFileSync(path.join(workspace.execution_root, "app.mjs"), "utf8"), /WIP/);
});

function pinnedEolFixture(t) {
  const root = fixture(t); git(root, "config", "core.autocrlf", "true");
  fs.writeFileSync(path.join(root, "check.mjs"), "process.exit(0);\n");
  fs.writeFileSync(path.join(root, "package.json"), '{"name":"pinned-checks"}\n');
  git(root, "add", "check.mjs", "package.json"); git(root, "commit", "-qm", "verification inputs");
  fs.mkdirSync(path.join(root, ".ai"));
  fs.writeFileSync(path.join(root, ".ai/verification.json"), JSON.stringify({ schema_version: 1, review_required: false, checks: [{ id: "checks", kind: "test", command: process.execPath, args: ["check.mjs"], parser: "exit", required: true, commit: true, timeout_ms: 5000, tool_version: process.version }] }));
  installVerificationPolicy({ target: root });
  return root;
}

test("new owned checkouts retain the exact pinned verification bytes through automatic EOL conversion", t => {
  const root = pinnedEolFixture(t);
  fs.appendFileSync(path.join(root, "app.mjs"), "// staged origin WIP\n"); git(root, "add", "app.mjs");
  fs.writeFileSync(path.join(root, "draft.txt"), "preserve untracked origin WIP\n");
  const before = { staged: git(root, "diff", "--cached", "--binary"), status: git(root, "status", "--porcelain=v1"), app: fs.readFileSync(path.join(root, "app.mjs"), "utf8") };
  const workspace = prepare(root);
  for (const file of ["check.mjs", "package.json"]) assert.deepEqual(fs.readFileSync(path.join(workspace.execution_root, file)), fs.readFileSync(path.join(root, file)));
  assert.doesNotThrow(() => loadVerificationPolicy(workspace.execution_root));
  assert.equal(git(workspace.execution_root, "diff", "--name-only", "HEAD"), "");
  assert.equal(git(workspace.execution_root, "status", "--porcelain=v1"), "", "trusted EOL restoration must remain clean for ordinary Git delivery and rebase");
  fs.writeFileSync(path.join(workspace.execution_root, "check.mjs"), "process.exit(1);\n");
  assert.match(git(workspace.execution_root, "status", "--porcelain=v1"), /M check\.mjs/, "stat invalidation cannot hide subsequent real check changes");
  assert.throws(() => loadVerificationPolicy(workspace.execution_root), /changed|differ|drift|protected/i);
  assert.deepEqual({ staged: git(root, "diff", "--cached", "--binary"), status: git(root, "status", "--porcelain=v1"), app: fs.readFileSync(path.join(root, "app.mjs"), "utf8") }, before);
});

test("protected EOL stat refresh preserves staged work, raw dirty bytes, index flags and a foreign index lock", t => {
  const root = pinnedEolFixture(t), workspace = prepare(root), execution = workspace.execution_root;
  fs.writeFileSync(path.join(execution, "app.mjs"), "export const staged = true;\n"); git(execution, "add", "app.mjs");
  fs.appendFileSync(path.join(execution, "app.mjs"), "// preserve unstaged work\n");
  fs.writeFileSync(path.join(execution, "draft.txt"), "preserve untracked work\n");
  fs.writeFileSync(path.join(execution, "intent.mjs"), "export const pending = true;\n"); git(execution, "add", "-N", "intent.mjs");
  git(execution, "update-index", "--assume-unchanged", "package.json");
  const snapshot = () => ({ entries: git(execution, "ls-files", "--stage", "-v"), staged: git(execution, "diff", "--cached", "--raw", "--no-abbrev"), diff: git(execution, "diff", "--binary"), app: fs.readFileSync(path.join(execution, "app.mjs")), intent: fs.readFileSync(path.join(execution, "intent.mjs")), draft: fs.readFileSync(path.join(execution, "draft.txt")) });
  const before = snapshot(), index = path.resolve(execution, git(execution, "rev-parse", "--git-path", "index"));
  const lock = `${index}.lock`; fs.writeFileSync(lock, "another Git operation owns this lock", { flag: "wx" });
  assert.throws(() => restorePinnedVerificationEol({ originRoot: root, executionRoot: execution }), /EEXIST/);
  assert.equal(fs.readFileSync(lock, "utf8"), "another Git operation owns this lock");
  assert.deepEqual(snapshot(), before); fs.unlinkSync(lock);
  const check = path.join(execution, "check.mjs"), pinned = fs.readFileSync(check);
  fs.writeFileSync(check, pinned.toString("utf8").replaceAll("\n", "\r\n"));
  assert.deepEqual(restorePinnedVerificationEol({ originRoot: root, executionRoot: execution }).restored_paths, ["check.mjs"]);
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(fs.readFileSync(check), pinned);
  assert.doesNotMatch(git(execution, "status", "--porcelain=v1"), /check\.mjs/);
  assert.equal(fs.existsSync(lock), false);
});

test("protected EOL stat refresh rejects changing intent-to-add without publishing an index", t => {
  const root = pinnedEolFixture(t), workspace = prepare(root), execution = workspace.execution_root;
  git(execution, "rm", "--cached", "check.mjs"); git(execution, "add", "-N", "check.mjs");
  const index = path.resolve(execution, git(execution, "rev-parse", "--git-path", "index"));
  const before = fs.readFileSync(index), check = fs.readFileSync(path.join(execution, "check.mjs"));
  assert.throws(() => restorePinnedVerificationEol({ originRoot: root, executionRoot: execution }), /changed staged work or index flags/);
  assert.deepEqual(fs.readFileSync(index), before);
  assert.deepEqual(fs.readFileSync(path.join(execution, "check.mjs")), check);
  assert.equal(fs.existsSync(`${index}.lock`), false);
});

test("protected EOL stat refresh never invokes configured content filters", t => {
  const root = pinnedEolFixture(t), workspace = prepare(root), execution = workspace.execution_root;
  const program = path.join(execution, ".ai-agent-kit/filter.cjs"), marker = path.join(execution, ".ai-agent-kit/filter-ran");
  fs.writeFileSync(program, "const fs=require('node:fs');fs.writeFileSync('.ai-agent-kit/filter-ran','ran');process.stdout.write(fs.readFileSync(0));\n");
  fs.writeFileSync(path.join(execution, ".gitattributes"), "check.mjs filter=stat-fixture\napp.mjs filter=stat-fixture\n");
  const dirtyApp = "export const userDirty = true;\n"; fs.writeFileSync(path.join(execution, "app.mjs"), dirtyApp);
  git(root, "config", "filter.stat-fixture.clean", `"${process.execPath.replaceAll("\\", "/")}" "${program.replaceAll("\\", "/")}"`);
  const index = path.resolve(execution, git(execution, "rev-parse", "--git-path", "index"));
  const before = git(execution, "ls-files", "--stage", "-v");
  const inherited = process.env.git_index_file; process.env.git_index_file = path.join(root, ".git/foreign-index");
  try { restorePinnedVerificationEol({ originRoot: root, executionRoot: execution }); }
  finally { if (inherited == null) delete process.env.git_index_file; else process.env.git_index_file = inherited; }
  assert.equal(fs.existsSync(marker), false);
  assert.equal(fs.existsSync(path.join(root, ".git/foreign-index")), false);
  assert.equal(git(execution, "ls-files", "--stage", "-v"), before);
  assert.equal(fs.readFileSync(path.join(execution, "app.mjs"), "utf8"), dirtyApp);
  assert.equal(fs.existsSync(`${index}.lock`), false);
});

test("pinned EOL restoration preserves changed source and destination check behavior", t => {
  const root = pinnedEolFixture(t), workspace = prepare(root);
  const source = path.join(root, "check.mjs"), destination = path.join(workspace.execution_root, "check.mjs");
  const original = fs.readFileSync(source);
  const converted = Buffer.from(original.toString("utf8").replaceAll("\n", "\r\n"));
  fs.writeFileSync(destination, converted);
  fs.writeFileSync(source, "process.exit(1);\n");
  assert.throws(() => restorePinnedVerificationEol({ originRoot: root, executionRoot: workspace.execution_root }), /source changed/);
  assert.deepEqual(fs.readFileSync(destination), converted);
  fs.writeFileSync(source, original); fs.writeFileSync(destination, "process.exit(2);\r\n");
  assert.throws(() => restorePinnedVerificationEol({ originRoot: root, executionRoot: workspace.execution_root }), /destination behavior differs/);
  assert.equal(fs.readFileSync(destination, "utf8"), "process.exit(2);\r\n");
  assert.deepEqual(fs.readFileSync(source), original);
});

test("an exact pinned checkout preserves unrelated protected origin WIP without reading it for restoration", t => {
  const root = pinnedEolFixture(t), source = path.join(root, "check.mjs");
  git(root, "config", "core.autocrlf", "false");
  fs.writeFileSync(source, "process.exit(1);\n");
  git(root, "add", "check.mjs");
  const before = { status: git(root, "status", "--porcelain=v1"), staged: git(root, "diff", "--cached", "--binary"), content: fs.readFileSync(source, "utf8") };
  const workspace = prepare(root);
  assert.equal(fs.readFileSync(path.join(workspace.execution_root, "check.mjs"), "utf8"), "process.exit(0);\n");
  assert.doesNotThrow(() => loadVerificationPolicy(workspace.execution_root));
  assert.deepEqual({ status: git(root, "status", "--porcelain=v1"), staged: git(root, "diff", "--cached", "--binary"), content: fs.readFileSync(source, "utf8") }, before);
});

test("interrupted owned workspace setup retries pinned EOL restoration before recording the task", t => {
  const root = pinnedEolFixture(t), source = path.join(root, "check.mjs"), original = fs.readFileSync(source);
  fs.writeFileSync(source, "process.exit(1);\n");
  assert.throws(() => prepare(root), /source changed/);
  assert.equal(inspectChatWorkspaces({ target: root }).length, 0);
  assert.equal(fs.readFileSync(source, "utf8"), "process.exit(1);\n");
  fs.writeFileSync(source, original);
  const workspace = prepare(root);
  assert.doesNotThrow(() => loadVerificationPolicy(workspace.execution_root));
  assert.deepEqual(fs.readFileSync(path.join(workspace.execution_root, "check.mjs")), original);
  assert.equal(inspectChatWorkspaces({ target: root }).length, 1);
  fs.writeFileSync(path.join(workspace.execution_root, "check.mjs"), "process.exit(2);\r\n");
  assert.equal(prepare(root).execution_root, workspace.execution_root);
  assert.equal(fs.readFileSync(path.join(workspace.execution_root, "check.mjs"), "utf8"), "process.exit(2);\r\n", "registered task WIP is never repaired during resume");
});

test("an interrupted EOL temporary write leaves the original check intact and retries safely", t => {
  const root = pinnedEolFixture(t), workspace = prepare(root);
  const source = fs.readFileSync(path.join(root, "check.mjs")), destination = path.join(workspace.execution_root, "check.mjs");
  const converted = Buffer.from(source.toString("utf8").replaceAll("\n", "\r\n"));
  fs.writeFileSync(destination, converted);
  const mode = fs.statSync(destination).mode;
  const write = fs.writeFileSync;
  fs.writeFileSync = function(file, bytes, options) {
    if (typeof file === "string" && file.includes(path.join(".ai-agent-kit", "eol-restore"))) {
      write(file, bytes.subarray(0, Math.max(1, bytes.length - 2)), options);
      throw Object.assign(new Error("simulated interrupted temporary write"), { code: "EIO" });
    }
    return write(file, bytes, options);
  };
  try { assert.throws(() => restorePinnedVerificationEol({ originRoot: root, executionRoot: workspace.execution_root }), /interrupted temporary write/); }
  finally { fs.writeFileSync = write; }
  assert.deepEqual(fs.readFileSync(destination), converted);
  assert.equal(fs.statSync(destination).mode, mode);
  assert.deepEqual(fs.readdirSync(path.join(workspace.execution_root, ".ai-agent-kit/eol-restore")), []);
  assert.deepEqual(restorePinnedVerificationEol({ originRoot: root, executionRoot: workspace.execution_root }).restored_paths, ["check.mjs"]);
  assert.deepEqual(fs.readFileSync(destination), source); assert.equal(fs.statSync(destination).mode, mode);
  assert.doesNotThrow(() => loadVerificationPolicy(workspace.execution_root));
});

test("workspace preparation is stable after task edits and across real process races", async t => {
  const root = fixture(t);
  const script = `import {prepareChatWorkspace} from ${JSON.stringify(moduleUrl)}; process.stdout.write(JSON.stringify(prepareChatWorkspace(${JSON.stringify({ target: root, id: "RACE", sessionKey: key("race") })})));`;
  const run = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", script]); let stdout = "", stderr = "";
    child.stdout.on("data", data => { stdout += data; }); child.stderr.on("data", data => { stderr += data; });
    child.on("error", reject); child.on("close", code => { if (code !== 0) reject(new Error(stderr)); else resolve(JSON.parse(stdout)); });
  });
  const [a, b] = await Promise.all([run(), run()]);
  assert.equal(a.execution_root, b.execution_root);
  assert.equal(inspectChatWorkspaces({ target: root }).length, 1);
  fs.appendFileSync(path.join(a.execution_root, "app.mjs"), "// task WIP\n");
  assert.equal(prepare(root, "RACE", "race").execution_root, a.execution_root);
  assert.match(fs.readFileSync(path.join(a.execution_root, "app.mjs"), "utf8"), /task WIP/);
  assert.throws(() => prepare(root, "RACE", "another"), /another conversation/);
});

test("installed scaffold retains exact runtime, relocates metadata and excludes local approvals and credentials", t => {
  const root = fixture(t);
  fs.mkdirSync(path.join(root, ".ai/scripts"), { recursive: true });
  fs.mkdirSync(path.join(root, ".ai/local"), { recursive: true });
  fs.mkdirSync(path.join(root, ".codex"), { recursive: true });
  fs.mkdirSync(path.join(root, ".ai-agent-kit"), { recursive: true });
  fs.writeFileSync(path.join(root, ".ai/scripts/kit.mjs"), 'import "@hunpeolabs/ai-agent-kit/dist/src/cli.mjs";\n');
  fs.writeFileSync(path.join(root, ".ai/verification.json"), '{"schema_version":1}');
  fs.writeFileSync(path.join(root, ".ai/local/implementation-approval.md"), "Approval status: APPROVED");
  fs.writeFileSync(path.join(root, ".codex/auth.json"), '{"token":"never copy"}');
  fs.writeFileSync(path.join(root, ".ai-agent-kit/installation.json"), JSON.stringify({ repositoryRoot: root, version: "fixture", managedFiles: [] }));
  const workspace = prepare(root);
  const script = fs.readFileSync(path.join(workspace.execution_root, ".ai/scripts/kit.mjs"), "utf8");
  assert.match(script, /file:/); assert.doesNotMatch(script, /@hunpeolabs\/ai-agent-kit\/dist/);
  assert.equal(fs.existsSync(path.join(workspace.execution_root, ".ai/local/implementation-approval.md")), false);
  assert.equal(fs.existsSync(path.join(workspace.execution_root, ".codex/auth.json")), false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(workspace.execution_root, ".ai-agent-kit/installation.json"), "utf8")).repositoryRoot, workspace.execution_root);
  assert.equal(fs.existsSync(path.join(workspace.execution_root, "node_modules")), false);
});

test("unborn repositories fail clearly before creating control state or worktrees", t => {
  const root = fixture(t, false), before = git(root, "status", "--porcelain=v1");
  assert.throws(() => prepare(root), /initial Git commit/);
  assert.equal(fs.existsSync(path.join(root, ".ai-agent-kit")), false);
  assert.equal(fs.existsSync(path.join(root, ".git/ai-agent-kit")), false);
  assert.equal(git(root, "status", "--porcelain=v1"), before);
});

test("internal workspace provisioning never executes repository checkout hooks", t => {
  const root = fixture(t), hook = path.join(root, ".git/hooks/post-checkout");
  fs.writeFileSync(hook, "#!/bin/sh\nprintf 'unexpected hook' > hook-ran.txt\n", { mode: 0o755 });
  const workspace = prepare(root);
  assert.equal(fs.existsSync(path.join(root, "hook-ran.txt")), false);
  assert.equal(fs.existsSync(path.join(workspace.execution_root, "hook-ran.txt")), false);
});

test("symlinked roots, scaffolds and unowned path or branch collisions are preserved", t => {
  const root = fixture(t);
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "aak-workspace-outside-")));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.symlinkSync(outside, path.join(root, ".ai-agent-kit"), "dir");
  assert.throws(() => prepare(root), /symbolic links/);
  assert.deepEqual(fs.readdirSync(outside), []);
  fs.unlinkSync(path.join(root, ".ai-agent-kit"));
  fs.mkdirSync(path.join(root, ".ai-agent-kit/worktrees"), { recursive: true });
  const collision = path.join(root, ".ai-agent-kit/worktrees", `A-${key("A").slice(0, 12)}`);
  fs.mkdirSync(collision); fs.writeFileSync(path.join(collision, "keep.txt"), "owned by user");
  assert.throws(() => prepare(root), /without this task's ownership/);
  assert.equal(fs.readFileSync(path.join(collision, "keep.txt"), "utf8"), "owned by user");
  git(root, "branch", `hunpeolabs/chat-B-${key("B").slice(0, 12)}`);
  assert.throws(() => prepare(root, "B"), /without this task's ownership/);
  fs.symlinkSync(outside, path.join(root, ".ai"), "dir");
  assert.throws(() => prepare(root, "C"), /symbolic links/);
  fs.unlinkSync(path.join(root, ".ai"));
  fs.mkdirSync(path.join(root, ".ai/custom-skill"), { recursive: true });
  fs.symlinkSync(outside, path.join(root, ".ai/custom-skill/external"), "dir");
  const isolated = prepare(root, "C");
  assert.equal(fs.existsSync(path.join(isolated.execution_root, ".ai/custom-skill")), false, "user-owned sibling skills are neither traversed nor copied");
  assert.deepEqual(fs.readdirSync(outside), []);
  fs.mkdirSync(path.join(root, ".ai/scripts"), { recursive: true });
  fs.symlinkSync(outside, path.join(root, ".ai/scripts/kit.mjs"));
  assert.throws(() => prepare(root, "D"), /symbolic links/);
});

test("workspace validation rejects branch drift, unowned descriptors and other repositories", t => {
  const root = fixture(t), other = fixture(t), workspace = prepare(root);
  assert.throws(() => validateChatWorkspace({ target: other, workspace }), /different repository/);
  assert.throws(() => validateChatWorkspace({ target: root, workspace: { ...workspace, session_key: key("intruder") } }), /owner/);
  git(workspace.execution_root, "switch", "-qc", "unrelated-branch");
  assert.throws(() => validateChatWorkspace({ target: root, workspace }), /branch or Git identity/);
});

test("task routing relocates only repository execution locations and rejects external or linked paths", t => {
  const root = fixture(t), workspace = prepare(root);
  const task = { id: "A", goal: "Preserve goal", workflow_routing: { target: path.join(root, "new-component"), workspace_root: root, state_target: root, scope: "new_module" }, acceptance_criteria: ["Preserve acceptance"] };
  const moved = relocateChatTask({ task, originRoot: root, executionRoot: workspace.execution_root });
  assert.equal(moved.workflow_routing.target, path.join(workspace.execution_root, "new-component"));
  assert.equal(moved.workflow_routing.workspace_root, workspace.execution_root);
  assert.equal(task.workflow_routing.workspace_root, root);
  assert.deepEqual(moved.acceptance_criteria, task.acceptance_criteria);
  assert.throws(() => relocateChatTask({ task: { workflow_routing: { target: path.dirname(root) } }, originRoot: root, executionRoot: workspace.execution_root }), /outside/);
  fs.symlinkSync(path.dirname(root), path.join(root, "external"), "dir");
  assert.throws(() => relocateChatTask({ task: { workflow_routing: { target: path.join(root, "external/file") } }, originRoot: root, executionRoot: workspace.execution_root }), /symbolic links/);
});
