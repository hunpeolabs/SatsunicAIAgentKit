import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { inspectChatWorkspaces, validateChatWorkspace } from "./chat-workspace.mjs";
import { controlEvents, controlMutation } from "./managed-control.mjs";
import { deliveryDigest, deliveryId, deliveryText, deliveryFile, readDeliveryJson } from "./delivery-evidence.mjs";
import { loadVerificationPolicy, verificationDecision } from "./verification.mjs";
import { sameFilesystemPath } from "./paths.mjs";
import { coordinateChatTask } from "./chat-coordination.mjs";

function git(root, args) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^GIT_/i.test(key)) delete env[key];
  Object.assign(env, { GIT_OPTIONAL_LOCKS: "0", GIT_NO_REPLACE_OBJECTS: "1" });
  const result = spawnSync("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: root, env, encoding: "utf8", timeout: 15000, maxBuffer: 16 * 1024 * 1024, shell: false });
  if (result.error || result.status !== 0) throw new Error(`Chat delivery Git inspection failed: ${result.error?.message ?? result.stderr.trim()}`.slice(0, 1000));
  return args.includes("-z") ? result.stdout : result.stdout.trim();
}
// Identical to delivery-units' binding, rechecked by its provider before writes.
function requirementSnapshot(task) {
  const route = task.workflow_routing;
  return { goal: task.goal, acceptance: task.acceptance_criteria, plan: task.plan, context: task.context, capability_hash: task.capability_hash, workflow_scope: route ? { target: route.target, scope: route.scope, task_intent: route.task_intent, workflow: route.workflow } : null };
}
function latestUnits(events, id) { return [...new Map(events.filter(event => event.type === "delivery.unit" && event.unit.task_id === id).map(event => [event.unit.id, event.unit])).values()]; }
function coordinateWorkspace({ target, workspace, id, deadline }) {
  // A conversation can finish A and start B while A's MR remains pending. Its
  // durable A binding still owns A; never borrow the newer task's workspace.
  const binding = controlEvents(target, "chat.binding").find(event => event.session_key === workspace.session_key && event.task_id === id && event.root === workspace.origin_root);
  const session = controlEvents(target, "chat.session").filter(event => event.session_key === workspace.session_key && event.task_id === id && event.execution_root === workspace.execution_root).at(-1);
  if (!binding || !session || session.root !== workspace.origin_root || session.workspace?.branch !== workspace.branch) throw new Error("Chat delivery requires the matching recorded conversation/task workspace binding");
  const verified = validateChatWorkspace({ target, workspace: session.workspace });
  if (verified.execution_root !== workspace.execution_root || verified.branch !== workspace.branch) throw new Error("Chat delivery conversation workspace changed");
  return coordinateChatTask({ session, deadline });
}

// Also used by the existing delivery provider immediately before any network call.
export function checkChatDeliveryCoordination({ target, unit }) {
  if (!unit.chat_workspace) return null;
  const owner = unit.chat_workspace;
  const workspace = inspectChatWorkspaces({ target }).find(entry => entry.task_id === unit.task_id && entry.session_key === owner.session_key && entry.execution_root === unit.worktree && entry.branch === unit.branch && entry.origin_root === owner.origin_root);
  if (!workspace) throw new Error("Chat delivery workspace ownership changed; preserve and inspect the existing task branch");
  assertOwnBranchDiff(target, workspace, cleanCandidate(unit.worktree, unit.base_ref));
  return coordinateWorkspace({ target, workspace, id: unit.task_id });
}
function cleanCandidate(root, baseRef) {
  if (typeof baseRef !== "string" || !baseRef || baseRef.startsWith("-") || /[\x00-\x20\x7f]/.test(baseRef)) throw new Error("Chat delivery requires a named destination branch");
  if (git(root, ["check-ref-format", "--branch", baseRef]) !== baseRef) throw new Error("Invalid chat delivery destination branch");
  // Commit IDs support local comparison but cannot be a remote MR destination.
  const baseCommit = git(root, ["rev-parse", "--verify", `refs/heads/${baseRef}^{commit}`]);
  const head = git(root, ["rev-parse", "--verify", "HEAD^{commit}"]);
  git(root, ["merge-base", "--is-ancestor", baseCommit, head]);
  if (git(root, ["status", "--porcelain=v1", "--untracked-files=all"])) throw new Error("Chat delivery requires a clean task worktree; preserve and commit only the task's intended changes before preparing delivery");
  const files = git(root, ["diff", "--no-ext-diff", "--no-renames", "--name-only", "-z", `${baseCommit}..${head}`, "--"]).split("\0").filter(Boolean);
  if (!files.length || files.length > 5000) throw new Error("Chat delivery needs a nonempty bounded task diff against its destination branch");
  for (const file of files) {
    if (file.startsWith(".ai-agent-kit/") || file === ".ai-agent-kit" || /[\x00-\x1f\x7f]/.test(file)) throw new Error("Runtime state and unsafe paths cannot be included in a chat MR");
    deliveryFile(root, file);
  }
  for (const ref of [baseCommit, head]) {
    const entries = git(root, ["ls-tree", "-r", "-z", ref, "--", ...files]).split("\0").filter(Boolean);
    if (entries.some(entry => /^(?:120000|160000) /.test(entry))) throw new Error("Symlink and submodule changes require separate delivery ownership");
  }
  return { base_commit: baseCommit, head_commit: head, files };
}
function createdBranchHistory(root, branch, common) {
  const records = git(root, ["reflog", "show", "--format=%H%x00%gs", "--max-count=5001", `refs/heads/${branch}`]).split("\n").filter(Boolean);
  if (records.length > 5000) throw new Error("Shared task history exceeds its bounded ownership inspection; preserve the branches and inspect their source history before delivery");
  return new Set(records.flatMap(record => {
    const [commit, action] = record.split("\0");
    // Creation/reset/rebase acquisition entries do not prove that this branch
    // created an inherited commit. Only direct branch outcomes identify owners.
    return /^[a-f0-9]{40,64}$/.test(commit) && common.has(commit) && /^(?:commit(?: \([^)]*\))?|cherry-pick|revert|merge [^:]+): /.test(action ?? "") ? [commit] : [];
  }));
}
function assertOwnBranchDiff(target, workspace, facts) {
  let recordedUnits;
  const recordedPeerHead = peer => {
    recordedUnits ??= controlEvents(target, "delivery.unit");
    const owner = { origin_root: peer.origin_root, execution_root: peer.execution_root, session_key: peer.session_key, branch: peer.branch };
    const matches = latestUnits(recordedUnits, peer.task_id).filter(unit => unit.branch === peer.branch && unit.worktree === peer.execution_root && unit.chat_session_key === peer.session_key && unit.chat_workspace && deliveryDigest(unit.chat_workspace) === deliveryDigest(owner));
    if (matches.length !== 1) return null;
    const head = matches[0].head_commit ?? matches[0].pushed_commit ?? matches[0].prepared_commit;
    return /^[a-f0-9]{40,64}$/.test(head ?? "") ? head : null;
  };
  for (const peer of inspectChatWorkspaces({ target })) {
    if (peer.task_id === workspace.task_id || peer.branch === workspace.branch) continue;
    const peerRef = `refs/heads/${peer.branch}`;
    const record = git(workspace.execution_root, ["for-each-ref", "--format=%(refname)%00%(objectname)", peerRef]).split("\n").map(value => value.split("\0")).find(([name]) => name === peerRef);
    const peerRefMissing = !record;
    let shared;
    const peerHead = record?.[1] ?? recordedPeerHead(peer);
    if (!peerHead) continue; // Fresh coordination reports unavailable peer ownership.
    try { shared = git(workspace.execution_root, ["merge-base", peerHead, facts.head_commit]); }
    catch { throw new Error("Recorded peer task history is unavailable. Preserve both task branches and inspect their recorded source commits before delivery."); }
    const includedInDestination = git(workspace.execution_root, ["merge-base", shared, facts.base_commit]) === shared;
    if (includedInDestination) continue;
    // Equal tips can be reset/rebase acquisitions too. Prove ownership for all
    // shared history outside the destination, including a peer's earlier tip.
    const common = new Set(git(workspace.execution_root, ["rev-list", "--max-count=5001", shared, "--not", facts.base_commit]).split("\n").filter(Boolean));
    if (common.size > 5000) throw new Error("Shared task history exceeds its bounded ownership inspection; preserve the branches and inspect their source history before delivery");
    const peerCreated = peerRefMissing ? new Set() : createdBranchHistory(workspace.execution_root, peer.branch, common);
    const ownCreated = createdBranchHistory(workspace.execution_root, workspace.branch, common);
    if (!peerCreated.size && [...common].every(commit => ownCreated.has(commit))) continue;
    if (!peerCreated.size) throw new Error("Shared task history ownership is unavailable. Preserve both branches, inspect their original task commits and replay only this task's changes onto its intended MR base before delivery.");
    throw new Error(`Task branch includes unmerged history shared with chat ${peer.task_id}. Rebase onto its verified branch and prepare this task with --base ${peer.branch} so its MR contains only its own changes.`);
  }
}

/** Adopt an existing owned task branch into the scoped delivery path. */
export function prepareChatDelivery(options = {}) {
  const target = fs.realpathSync(path.resolve(options.target ?? process.cwd()));
  const id = deliveryId(options.id);
  const matches = inspectChatWorkspaces({ target }).filter(workspace => workspace.task_id === id && (sameFilesystemPath(workspace.origin_root, target) || sameFilesystemPath(workspace.execution_root, target)));
  if (matches.length !== 1) throw new Error("Chat delivery requires exactly one recorded workspace owned by this task and repository");
  const workspace = validateChatWorkspace({ target, workspace: matches[0] });
  const root = workspace.execution_root, taskFile = `.ai-agent-kit/runtime/tasks/${id}.json`;
  const task = readDeliveryJson(root, taskFile);
  if (task.id !== id) throw new Error("Chat delivery task does not match the workspace owner");
  const baseRef = options.base ?? workspace.base_ref;
  if (baseRef === workspace.branch) throw new Error("Chat MR source and destination branches must be different");
  const facts = cleanCandidate(root, baseRef), policy = loadVerificationPolicy(root);
  assertOwnBranchDiff(root, workspace, facts);
  const report = verificationDecision({ target: root, id });
  if (report.status !== "PASSED") throw new Error(`Chat delivery requires current passing task verification before adoption: ${(report.blockers ?? []).join("; ")}`.slice(0, 2000));
  const coordination = coordinateWorkspace({ target: root, workspace, id, deadline: options.deadline });
  if (!coordination?.merge_ready) throw new Error(`Chat delivery synchronization requires automatic repair or inspection before delivery: ${coordination?.next_action ?? "Current combined coordination is unavailable"}`);
  const requirements = deliveryDigest(requirementSnapshot(task)), policyHash = deliveryDigest(policy);
  const owner = { origin_root: workspace.origin_root, execution_root: root, session_key: workspace.session_key, branch: workspace.branch };
  const expected = {
    id: "change", task_id: id, verification_task_id: id, issue: null,
    purpose: deliveryText(task.goal, "Task purpose"), scope: deliveryText(task.goal, "Task scope"), files: facts.files, contracts: [], dependencies: [],
    acceptance: (task.acceptance_criteria ?? []).map(value => deliveryText(value, "Task acceptance")),
    verification: policy.checks.map(check => `Pinned ${check.kind} check ${check.id}: parser ${check.parser}, ${check.required ? "required" : "optional"}.`),
    risk: "This task owns its isolated branch. Shared contracts and file interactions require current synchronization and combined verification before integration.",
    recovery: "Preserve the task branch and its MR; revert this task's commits through a separate reviewed change if recovery is needed.",
    size_budget: { changed_lines: 400, changed_files: 12 }, size_exception: null,
    base_ref: baseRef, base_commit: facts.base_commit, branch: workspace.branch, status: "BRANCH_CREATED", worktree: root, pr: null,
    created_at: new Date().toISOString(), requirement_hash: requirements, verification_policy_hash: policyHash,
    chat_workspace: owner, chat_session_key: workspace.session_key, prepared_commit: facts.head_commit, evidence_input_hash: report.input_hash, workspace_plan_hash: deliveryDigest(owner)
  };
  if (!expected.acceptance.length || !expected.verification.length) throw new Error("Chat delivery requires acceptance criteria and pinned verification checks");
  const unit = controlMutation(root, (events, append) => {
    // Recheck filesystem/ref facts inside the transaction without nested store calls.
    const current = cleanCandidate(root, baseRef);
    if (deliveryDigest(current) !== deliveryDigest(facts) || deliveryDigest(readDeliveryJson(root, taskFile)) !== deliveryDigest(task)) throw new Error("Chat task candidate or requirements changed during delivery preparation; retry current verification");
    const pinned = events.filter(event => event.type === "verification.policy").at(-1);
    if (!pinned || deliveryDigest(pinned.policy) !== policyHash) throw new Error("Chat verification policy changed during delivery preparation");
    const units = latestUnits(events, id);
    if (units.length) {
      if (units.length !== 1 || units[0].id !== "change" || !units[0].chat_workspace || deliveryDigest(units[0].chat_workspace) !== deliveryDigest(owner)) throw new Error("This task already has a different delivery plan; preserve its existing units and authorization");
      const existing = units[0];
      if (existing.base_ref !== baseRef || existing.base_commit !== facts.base_commit || deliveryDigest(existing.files) !== deliveryDigest(facts.files) || existing.requirement_hash !== requirements || existing.verification_policy_hash !== policyHash) throw new Error("Existing chat delivery scope, base or requirements changed; preserve the plan and reconcile it before remote delivery");
      if (existing.prepared_commit === facts.head_commit && existing.evidence_input_hash === report.input_hash) return existing;
      if (existing.pr || ["PUSHING", "PR_CREATING", "REMOTE_UNCERTAIN"].includes(existing.status)) throw new Error("Published or uncertain chat delivery must be reconciled through its existing MR before adopting a different candidate");
      const refreshed = { ...existing, prepared_commit: facts.head_commit, evidence_input_hash: report.input_hash };
      append("delivery.unit", { task_id: id, unit: refreshed }); return refreshed;
    }
    append("delivery.unit", { task_id: id, unit: expected }); return expected;
  });
  return { schema_version: 1, status: "LOCAL_READY", task_id: id, unit_id: "change", execution_root: root, unit, remote_mutated: false, authorization_required: true,
    next: {
      authorize: { target: root, args: ["units", "authorize", "--id", id, "--unit", "change", "--repository", "owner/repo", "--operations", "push,draft-pr", "--confirm"] },
      publish: { target: root, args: ["units", "publish", "--id", id, "--unit", "change"] }
    }
  };
}
