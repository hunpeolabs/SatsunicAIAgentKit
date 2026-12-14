import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { main } from "../src/cli.mjs";
import { inspectChatWorkspaceCompatibility, inspectChatWorkspaces } from "../src/chat-workspace.mjs";
import { startChatSession, updateChatSession, inspectChatSession } from "../src/chat-session.mjs";
import { installVerificationPolicy } from "../src/verification.mjs";

const git = (root, ...args) => execFileSync("git", ["--no-optional-locks", ...args], { cwd: root, encoding: "utf8" }).trim();
function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "aak-chat-handoff-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, "init", "-q", "-b", "dev"); git(root, "config", "user.name", "Fixture"); git(root, "config", "user.email", "fixture@invalid.local");
  fs.mkdirSync(path.join(root, ".ai")); fs.writeFileSync(path.join(root, ".gitignore"), ".ai-agent-kit/\n.ai/\n");
  fs.writeFileSync(path.join(root, "package.json"), '{"name":"fixture","type":"module"}\n'); fs.writeFileSync(path.join(root, "app.mjs"), "export function app() { return true; }\n");
  fs.writeFileSync(path.join(root, ".ai/verification.json"), JSON.stringify({ schema_version: 1, review_required: false, checks: [{ id: "behavior", kind: "test", command: process.execPath, args: ["-e", "process.exit(0)"], parser: "exit", timeout_ms: 5000, tool_version: process.version, required: true, commit: true }] }));
  git(root, "add", "."); git(root, "commit", "-qm", "fixture"); installVerificationPolicy({ target: root });
  const keys = ["AAK_HOST_ADAPTER", "AAK_HOST_SESSION_ID", "AAK_HOST_WORK_BRIDGE", "CODEX_THREAD_ID"];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  process.env.AAK_HOST_ADAPTER = "codex"; process.env.AAK_HOST_SESSION_ID = "owner"; process.env.AAK_HOST_WORK_BRIDGE = "1"; delete process.env.CODEX_THREAD_ID;
  t.after(() => { for (const key of keys) if (previous[key] == null) delete process.env[key]; else process.env[key] = previous[key]; });
  startChatSession({ target: root, adapter: "codex", sessionId: "owner" });
  return root;
}
async function work(root, id, extra = []) {
  const logs = [];
  const code = await main(["work", "--target", root, "--id", id, "--goal", "Extend existing application behavior", "--scope", "existing", "--format", "json", ...extra], { log(value) { logs.push(value); } });
  return { code, result: JSON.parse(logs.at(-1)) };
}

test("an unrelated historical product flow does not disable isolation for new engineering tasks", async t => {
  const root = fixture(t);
  fs.mkdirSync(path.join(root, ".ai-agent-kit/product/OLD"), { recursive: true }); fs.writeFileSync(path.join(root, ".ai-agent-kit/product/OLD/flow.json"), "{}");
  assert.equal(inspectChatWorkspaceCompatibility({ target: root, id: "NEW", routing: { workflow: "existing_project_developer" } }).isolated, true);
  assert.equal(inspectChatWorkspaceCompatibility({ target: root, id: "OLD", routing: { workflow: "existing_project_developer" } }).isolated, false);
  assert.equal(inspectChatWorkspaceCompatibility({ target: root, id: "NEW", task: { product_contract: { path: "contract.json" } } }).isolated, false);
  const routed = await work(root, "NEW");
  assert.equal(routed.code, 0); assert.equal(routed.result.coordination.mode, "ISOLATED_TASK");
  assert.equal(inspectChatWorkspaces({ target: root }).length, 1);
});

test("specialized corrections preserve an isolated task and its WIP before any routing or authority copy", async t => {
  const root = fixture(t); const routed = await work(root, "A"); assert.equal(routed.code, 0);
  const workspace = routed.result.workspace, taskFile = path.join(workspace.execution_root, ".ai-agent-kit/runtime/tasks/A.json");
  fs.appendFileSync(path.join(workspace.execution_root, "app.mjs"), "// preserve task WIP\n");
  fs.writeFileSync(path.join(workspace.execution_root, "draft.txt"), "preserve untracked work");
  const before = { task: fs.readFileSync(taskFile, "utf8"), status: git(workspace.execution_root, "status", "--porcelain=v1"), branch: git(workspace.execution_root, "branch", "--show-current"), app: fs.readFileSync(path.join(workspace.execution_root, "app.mjs"), "utf8") };
  for (const workflow of ["product_discovery", "mendix_migrate"]) {
    const handoff = await work(root, "A", ["--workflow", workflow, "--correction", "Use the requested specialized workflow"]);
    assert.equal(handoff.code, 1); assert.equal(handoff.result.status, "ROOT_BOUND_HANDOFF_REQUIRED");
    assert.equal(handoff.result.human_required, false); assert.equal(handoff.result.root, root); assert.equal(handoff.result.preserved_task.task_id, "A");
    assert.deepEqual({ task: fs.readFileSync(taskFile, "utf8"), status: git(workspace.execution_root, "status", "--porcelain=v1"), branch: git(workspace.execution_root, "branch", "--show-current"), app: fs.readFileSync(path.join(workspace.execution_root, "app.mjs"), "utf8") }, before);
    assert.equal(fs.existsSync(path.join(workspace.execution_root, ".ai-agent-kit/mendix-migrate")), false);
    assert.equal(fs.existsSync(path.join(root, ".ai-agent-kit/runtime/tasks/A.json")), false);
  }
  assert.equal((await work(root, "A")).code, 0, "the original engineering task remains usable");
  assert.equal(inspectChatSession({ target: root, adapter: "codex", sessionId: "owner" }).task_id, "A");
});

test("one conversation may coordinate its completed A while active B retains its own task binding", async t => {
  const root = fixture(t); assert.equal((await work(root, "A")).code, 0);
  updateChatSession({ target: root, adapter: "codex", sessionId: "owner", action: "complete" });
  assert.equal((await work(root, "B")).code, 0);
  const logs = [];
  assert.equal(await main(["chats", "coordinate", "--target", root, "--id", "A"], { log(value) { logs.push(value); } }), 0);
  const result = JSON.parse(logs.at(-1)); assert.equal(result.merge_ready, true); assert.ok(fs.existsSync(result.details_path));
  assert.equal(inspectChatSession({ target: root, adapter: "codex", sessionId: "owner" }).task_id, "B");
  startChatSession({ target: root, adapter: "codex", sessionId: "intruder" }); process.env.AAK_HOST_SESSION_ID = "intruder";
  await assert.rejects(main(["chats", "coordinate", "--target", root, "--id", "A"], { log() {} }), /another conversation/);
});

test("specialized handoff starts in a separate registered conversation while the original task remains active", async t => {
  const root = fixture(t); const routed = await work(root, "A"); assert.equal(routed.code, 0);
  const workspace = routed.result.workspace, taskFile = path.join(workspace.execution_root, ".ai-agent-kit/runtime/tasks/A.json");
  fs.appendFileSync(path.join(workspace.execution_root, "app.mjs"), "// preserve active task WIP\n");
  fs.writeFileSync(path.join(workspace.execution_root, "draft.txt"), "preserve task draft\n");
  fs.writeFileSync(path.join(root, "user-notes.txt"), "preserve origin WIP\n");
  const before = { task: fs.readFileSync(taskFile, "utf8"), status: git(workspace.execution_root, "status", "--porcelain=v1"), branch: git(workspace.execution_root, "branch", "--show-current"), head: git(workspace.execution_root, "rev-parse", "HEAD"), app: fs.readFileSync(path.join(workspace.execution_root, "app.mjs"), "utf8"), origin: git(root, "status", "--porcelain=v1") };
  const handoff = await work(root, "A", ["--workflow", "product_discovery", "--correction", "Discover the next product requirements"]);
  assert.equal(handoff.result.status, "ROOT_BOUND_HANDOFF_REQUIRED");
  assert.match(handoff.result.next_action, /separate host-registered conversation/);
  assert.match(handoff.result.next_action, /complete A through its normal verification/);
  await assert.rejects(work(root, "PRODUCT-B", ["--workflow", "product_discovery", "--intent", "discovery"]), /already has a task|cannot be replaced/i, "the existing chat retains its active engineering task");
  assert.equal(fs.existsSync(path.join(root, ".ai-agent-kit/runtime/tasks/PRODUCT-B.json")), false);
  startChatSession({ target: root, adapter: "codex", sessionId: "specialized-owner" });
  process.env.AAK_HOST_SESSION_ID = "specialized-owner";
  const specialized = await work(root, "PRODUCT-B", ["--workflow", "product_discovery", "--intent", "discovery", "--goal", "Discover the next product requirements"]);
  assert.equal(specialized.code, 0);
  assert.equal(specialized.result.routing.workflow, "product_discovery");
  assert.equal(specialized.result.routing.target, root);
  assert.equal(specialized.result.coordination.mode, "ROOT_BOUND_TASK");
  assert.equal(specialized.result.workspace, undefined);
  assert.equal(fs.existsSync(path.join(root, ".ai-agent-kit/runtime/tasks/PRODUCT-B.json")), true);
  assert.equal(fs.existsSync(path.join(workspace.execution_root, ".ai-agent-kit/runtime/tasks/PRODUCT-B.json")), false);
  const original = inspectChatSession({ target: root, adapter: "codex", sessionId: "owner" });
  assert.equal(original.task_id, "A"); assert.equal(original.status, "ACTIVE"); assert.equal(original.execution_root, workspace.execution_root);
  const next = inspectChatSession({ target: root, adapter: "codex", sessionId: "specialized-owner" });
  assert.equal(next.task_id, "PRODUCT-B"); assert.equal(next.root, root); assert.equal(next.workspace, undefined);
  assert.equal(inspectChatWorkspaces({ target: root }).length, 1);
  assert.deepEqual({ task: fs.readFileSync(taskFile, "utf8"), status: git(workspace.execution_root, "status", "--porcelain=v1"), branch: git(workspace.execution_root, "branch", "--show-current"), head: git(workspace.execution_root, "rev-parse", "HEAD"), app: fs.readFileSync(path.join(workspace.execution_root, "app.mjs"), "utf8"), origin: git(root, "status", "--porcelain=v1") }, before);
});

test("an inherited expired chat deadline stops coordination and the task can resume normally", async t => {
  const root = fixture(t); const routed = await work(root, "A"); assert.equal(routed.code, 0);
  const logs = [];
  const argv = ["chats", "coordinate", "--target", root, "--id", "A"];
  assert.equal(await main(argv, { log(value) { logs.push(value); } }, { chatDeadline: Date.now() - 1 }), 1);
  const stopped = JSON.parse(logs.at(-1));
  assert.equal(stopped.merge_ready, false); assert.equal(stopped.human_required, false);
  const details = JSON.parse(fs.readFileSync(stopped.details_path, "utf8"));
  assert.equal(details.reason_code, "TIME_BUDGET_EXHAUSTED"); assert.equal(details.resumable, true);
  assert.equal(inspectChatSession({ target: root, adapter: "codex", sessionId: "owner" }).task_id, "A");
  assert.equal(await main(argv, { log(value) { logs.push(value); } }), 0);
  assert.equal(JSON.parse(logs.at(-1)).merge_ready, true);
});
