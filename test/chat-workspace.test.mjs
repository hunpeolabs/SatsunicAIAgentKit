import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { prepareChatWorkspace, inspectChatWorkspaces, validateChatWorkspace, relocateChatTask } from "../src/chat-workspace.mjs";
import { deliveryDigest } from "../src/delivery-evidence.mjs";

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
