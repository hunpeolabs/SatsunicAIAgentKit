import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { sameFilesystemPath } from "./paths.mjs";
import { analyzeChatChanges } from "./chat-change-analysis.mjs";
import { copyChatWorkspaceScaffold, restorePinnedVerificationEol, relocateChatTask, validateChatWorkspace } from "./chat-workspace.mjs";
import { controlMutation } from "./managed-control.mjs";
import { deliveryCandidate, deliveryDigest, deliveryId, readDeliveryJson, writeDeliveryJson } from "./delivery-evidence.mjs";
import { runVerification, verificationDecision } from "./verification.mjs";

function gitEnvironment(extra = {}) {
  const env = { ...process.env, ...extra };
  for (const key of Object.keys(env)) if (/^GIT_/i.test(key)) delete env[key];
  for (const key of ["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_AUTHOR_DATE", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL", "GIT_COMMITTER_DATE"]) if (extra[key] != null) env[key] = extra[key];
  return { ...env, GIT_OPTIONAL_LOCKS: "0", GIT_NO_REPLACE_OBJECTS: "1" };
}
function git(root, args, options = {}) {
  const env = gitEnvironment(options.env);
  const configurations = spawnSync("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "config", "--null", "--name-only", "--get-regexp", "^(merge\\..*\\.driver|filter\\..*\\.(clean|smudge|process|required))$"], { cwd: root, env, encoding: "utf8", timeout: 15000, maxBuffer: 8 * 1024 * 1024, shell: false });
  if (configurations.error || ![0, 1].includes(configurations.status)) throw new Error("Cannot inspect safe Git preview filter configuration.");
  const safeConfig = configurations.stdout.split("\0").filter(Boolean).flatMap(key => ["-c", `${key}=${key.startsWith("merge.") || key.endsWith(".required") ? "false" : ""}`]);
  const result = spawnSync("git", ["--no-optional-locks", "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", ...safeConfig, ...args], { cwd: root, encoding: "utf8", timeout: 120_000, maxBuffer: 8 * 1024 * 1024, shell: false, ...options, env });
  if (result.error || result.status !== 0) throw new Error(`Chat sync Git operation failed: ${(result.error?.message ?? result.stderr ?? "unknown failure").trim().slice(0, 1500)}`);
  return result.stdout.trim();
}
function previewGitEnvironment(root) {
  const configurations = spawnSync("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "config", "--null", "--name-only", "--get-regexp", "^(merge\\..*\\.driver|filter\\..*\\.(clean|smudge|process|required))$"], { cwd: root, env: gitEnvironment(), encoding: "utf8", timeout: 15000, maxBuffer: 8 * 1024 * 1024, shell: false });
  if (configurations.error || ![0, 1].includes(configurations.status)) throw new Error("Cannot bind the raw preview Git configuration.");
  const previous = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^GIT_/i.test(key)));
  for (const key of Object.keys(process.env)) if (/^GIT_/i.test(key)) delete process.env[key];
  const overrides = [["core.hooksPath", "/dev/null"], ["core.fsmonitor", "false"], ...configurations.stdout.split("\0").filter(Boolean).map(key => [key, key.startsWith("merge.") || key.endsWith(".required") ? "false" : ""])];
  process.env.GIT_CONFIG_COUNT = String(overrides.length);
  overrides.forEach(([key, value], index) => { process.env[`GIT_CONFIG_KEY_${index}`] = key; process.env[`GIT_CONFIG_VALUE_${index}`] = value; });
  process.env.GIT_NO_REPLACE_OBJECTS = "1"; process.env.GIT_OPTIONAL_LOCKS = "0";
  return () => {
    for (const key of Object.keys(process.env)) if (/^GIT_/i.test(key)) delete process.env[key];
    Object.assign(process.env, previous);
  };
}
function safePath(root, destination) {
  const relative = path.relative(root, destination);
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error("Chat sync path must remain inside its control root.");
  let current = root;
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    try { if (fs.lstatSync(current).isSymbolicLink()) throw new Error("Chat sync paths cannot contain symbolic links."); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
}
function readOwnedMarker(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 16_384) throw new Error("Unsafe chat sync ownership marker.");
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
function createPreview(target, analysis, requirementHashes) {
  const root = fs.realpathSync.native(path.resolve(target));
  const common = fs.realpathSync.native(git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]));
  if (!sameFilesystemPath(common, analysis.evidence.common_git_dir)) throw new Error("Chat sync target belongs to another repository.");
  const fingerprint = deliveryDigest({ candidate_fingerprint: analysis.evidence.candidate_fingerprint, requirements: requirementHashes });
  if (!/^[a-f0-9]{64}$/.test(fingerprint ?? "") || !/^[a-f0-9]{40,64}$/.test(analysis.merge.tree ?? "")) throw new Error("Chat sync has no immutable combined candidate.");
  const previewRoot = path.join(root, ".ai-agent-kit", "chat-sync", fingerprint);
  const markerDirectory = path.join(common, "ai-agent-kit", "chat-sync");
  safePath(root, previewRoot); safePath(common, markerDirectory);
  const markerFile = path.join(markerDirectory, `${fingerprint}.json`);
  const ownership = { schema_version: 1, origin_root: root, preview_root: previewRoot, common_git_dir: common, fingerprint, candidate_fingerprint: analysis.evidence.candidate_fingerprint, requirements: requirementHashes, tree: analysis.merge.tree, left: analysis.evidence.left.synthetic, right: analysis.evidence.right.synthetic };
  return controlMutation(root, (events, append) => {
    safePath(root, previewRoot); safePath(common, markerFile);
    let marker = null;
    try { marker = readOwnedMarker(markerFile); } catch (error) { if (error.code !== "ENOENT") throw error; }
    if (marker && deliveryDigest(marker.ownership) !== deliveryDigest(ownership)) throw new Error("Chat sync preview ownership collision.");
    if (!marker) {
      try { fs.lstatSync(previewRoot); throw new Error("Chat sync preview already exists without task ownership."); }
      catch (error) { if (error.code !== "ENOENT") throw error; }
      const head = git(root, ["commit-tree", ownership.tree, "-p", ownership.left, "-p", ownership.right], {
        input: "AI Agent Kit combined chat verification preview\n",
        env: { ...process.env, GIT_AUTHOR_NAME: "AI Agent Kit", GIT_AUTHOR_EMAIL: "sync@invalid.local", GIT_COMMITTER_NAME: "AI Agent Kit", GIT_COMMITTER_EMAIL: "sync@invalid.local", GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z" }
      });
      marker = { ownership, head };
      fs.mkdirSync(markerDirectory, { recursive: true, mode: 0o700 });
      fs.writeFileSync(markerFile, `${JSON.stringify(marker)}\n`, { flag: "wx", mode: 0o600 });
    }
    if (!fs.existsSync(previewRoot)) {
      fs.mkdirSync(path.dirname(previewRoot), { recursive: true, mode: 0o700 });
      git(root, ["worktree", "add", "--detach", previewRoot, marker.head]);
    }
    safePath(root, previewRoot);
    if (!sameFilesystemPath(git(previewRoot, ["rev-parse", "--show-toplevel"]), previewRoot) || !sameFilesystemPath(git(previewRoot, ["rev-parse", "--path-format=absolute", "--git-common-dir"]), common) || git(previewRoot, ["rev-parse", "HEAD"]) !== marker.head || git(previewRoot, ["branch", "--show-current"])) throw new Error("Chat sync preview identity or detached candidate changed; preserve it and retry with a fresh source snapshot.");
    const observed = events.find(event => event.type === "chat.sync.preview" && event.fingerprint === fingerprint && event.origin_root === root);
    if (!observed) append("chat.sync.preview", { ...ownership, head: marker.head });
    return { root: previewRoot, head: marker.head, fingerprint, lock: `${markerFile}.lock` };
  });
}
function sourceTask(candidate) { return readDeliveryJson(candidate.execution_root, `.ai-agent-kit/runtime/tasks/${deliveryId(candidate.task_id)}.json`); }
function requirements(task) {
  const { id, goal, acceptance_criteria, context, plan, capability_hash, product_contract, workflow_routing } = task;
  return deliveryDigest({ id, goal, acceptance_criteria, context, plan, capability_hash, product_contract, workflow_routing });
}
export function chatSyncRequirementFingerprint(workspace) { return requirements(sourceTask(workspace)); }
export function canonicalChatSyncTarget(options = {}) {
  const target = fs.realpathSync.native(path.resolve(options.target ?? process.cwd()));
  const candidates = options.workspaces ?? [options.left, options.right];
  const owned = [];
  for (const workspace of candidates.filter(candidate => candidate?.origin_root != null)) {
    if (options.deadline != null && Date.now() >= options.deadline) throw new Error("Combined task ownership inspection reached its time budget.");
    owned.push(validateChatWorkspace({ target, workspace }));
  }
  if (!owned.length) return target; // Plain analysis candidates retain their explicit target.
  const origins = new Set(owned.map(workspace => fs.realpathSync.native(workspace.origin_root)));
  if (origins.size !== 1) throw new Error("Combined verification requires task workspaces with the same recorded origin.");
  return fs.realpathSync.native(owned[0].origin_root);
}
function combinedTask(left, right, preview, leftTask, rightTask) {
  const task = relocateChatTask({ task: rightTask, originRoot: right.execution_root, executionRoot: preview.root });
  task.id = `SYNC-${preview.fingerprint.slice(0, 24)}`;
  task.goal = `Validate combined task changes: ${leftTask.goal}\n${rightTask.goal}`;
  task.acceptance_criteria = [...new Set([...(leftTask.acceptance_criteria ?? []), ...(rightTask.acceptance_criteria ?? [])])];
  task.context = { ...task.context, chat_sync_source_contexts: { left: leftTask.context ?? null, right: rightTask.context ?? null } };
  task.chat_sync = { fingerprint: preview.fingerprint, left_task_id: left.task_id, right_task_id: right.task_id, delivery_branches_unchanged: true };
  return task;
}
function summary(report) { return { status: report.status, input_hash: report.input_hash ?? null, checks: report.checks ?? [], blockers: report.blockers ?? [], execution_status: report.execution_status ?? null }; }
function ownsExecutorGroup() {
  if (process.platform === "win32") return false;
  try { process.kill(-process.pid, 0); return true; } catch (error) { if (error.code === "EPERM") return true; if (error.code === "ESRCH") return false; throw error; }
}
function acquirePreviewLock(target, preview) {
  // Repository transactions serialize recovery as well as acquisition. A dead
  // process cannot leave this preview permanently RUNNING, and a live checker
  // never loses its lock merely because a time estimate expired.
  return controlMutation(target, () => {
    try {
      const stat = fs.lstatSync(preview.lock);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 4096) throw new Error("Unsafe combined verification lock.");
      const owner = JSON.parse(fs.readFileSync(preview.lock, "utf8"));
      if (owner.fingerprint !== preview.fingerprint || !Number.isInteger(owner.pid) || owner.pid < 1 || typeof owner.nonce !== "string" || !/^[a-f0-9-]{36}$/.test(owner.nonce)) throw new Error("Combined verification lock has invalid ownership.");
      try { process.kill(owner.pid, 0); return null; }
      catch (error) { if (error.code !== "ESRCH") return null; }
      // Background verification runs in its own detached executor group. A
      // surviving check still owns this preview after both job leaders die.
      if (process.platform !== "win32") {
        try { process.kill(-owner.pid, 0); return null; }
        catch (error) { if (error.code !== "ESRCH") return null; }
      }
      const current = fs.lstatSync(preview.lock);
      if (current.dev !== stat.dev || current.ino !== stat.ino || current.isSymbolicLink()) throw new Error("Combined verification lock changed during recovery.");
      fs.unlinkSync(preview.lock);
    } catch (error) { if (error.code !== "ENOENT") throw error; }
    const owner = { pid: process.pid, fingerprint: preview.fingerprint, nonce: crypto.randomUUID(), created_at: new Date().toISOString() };
    const fd = fs.openSync(preview.lock, "wx", 0o600);
    try { fs.writeFileSync(fd, `${JSON.stringify(owner)}\n`); } finally { fs.closeSync(fd); }
    return owner;
  });
}

/** Materialize and check a compatible combined snapshot. Source task branches,
 * indexes and files remain untouched; every task retains its separate MR. */
export function syncChatChanges(options = {}) {
  let target;
  try { target = canonicalChatSyncTarget(options); }
  catch (error) { return { schema_version: 1, status: "VERIFICATION_UNAVAILABLE", human_required: false, source_branches_mutated: false, remote_mutated: false, separate_merge_requests: true, local_checks: { status: "BLOCKED", checks: [], blockers: [error.message] }, next_action: "Restore the recorded task workspace ownership and retry combined verification; preserve every task branch and MR." }; }
  options = { ...options, target };
  const analysis = analyzeChatChanges(options);
  const base = { schema_version: 1, analysis, human_required: false, source_branches_mutated: false, remote_mutated: false, separate_merge_requests: true };
  if (analysis.merge.status === "CONFLICT") return { ...base, status: "AUTO_REPAIR_REQUIRED", affected_files: analysis.merge.conflicts, local_checks: { status: "NOT_RUN", checks: [] }, next_action: "Reconcile the conflicting behavior within the owning task branch, preserving both task requirements; recompare and retry combined checks. Ask the user only when requirements contradict or bounded repair cannot determine correct behavior." };
  if (analysis.merge.status !== "CLEAN") return { ...base, status: "UNKNOWN", local_checks: { status: "NOT_RUN", checks: [] }, next_action: analysis.next_action };
  let preview, lockOwner, restoreGitEnvironment, retainPreviewLock = false;
  try {
    const leftTask = sourceTask(options.left), rightTask = sourceTask(options.right);
    const requirementHashes = { left: requirements(leftTask), right: requirements(rightTask) };
    preview = createPreview(target, analysis, requirementHashes);
    lockOwner = acquirePreviewLock(target, preview);
    if (!lockOwner) return { ...base, status: "RUNNING", preview_root: preview.root, local_checks: { status: "RUNNING", checks: [] }, next_action: "Combined verification for this exact source snapshot is already running; continue independent task work and inspect its result later." };
    // Verification's existing Git readers must inspect these raw snapshot bytes
    // too. Scope overrides to this synchronous invocation and restore the host.
    restoreGitEnvironment = previewGitEnvironment(preview.root);
    copyChatWorkspaceScaffold({ originRoot: options.right.execution_root, executionRoot: preview.root });
    restorePinnedVerificationEol({ originRoot: target, executionRoot: preview.root });
    const task = combinedTask(options.left, options.right, preview, leftTask, rightTask);
    const relativeTask = `.ai-agent-kit/runtime/tasks/${task.id}.json`;
    const taskFile = path.join(preview.root, relativeTask);
    if (fs.existsSync(taskFile)) {
      if (deliveryDigest(readDeliveryJson(preview.root, relativeTask)) !== deliveryDigest(task)) throw new Error("Combined verification task changed; preserve its state and use a fresh source snapshot.");
    } else writeDeliveryJson(preview.root, relativeTask, task);
    if (git(preview.root, ["diff", "--name-only", "HEAD", "--"])) throw new Error("Combined preview contains tracked edits outside its immutable merge tree.");
    const previewCandidate = deliveryCandidate(preview.root);
    controlMutation(target, (events, append) => {
      const ready = events.find(event => event.type === "chat.sync.ready" && event.fingerprint === preview.fingerprint && event.preview_root === preview.root);
      if (ready && (deliveryDigest(ready.candidate) !== deliveryDigest(previewCandidate) || ready.task_hash !== deliveryDigest(task))) throw new Error("Combined preview changed after its first verification; preserve it and use a fresh source snapshot.");
      if (!ready) append("chat.sync.ready", { fingerprint: preview.fingerprint, preview_root: preview.root, candidate: previewCandidate, task_hash: deliveryDigest(task) });
    });
    let report = options.prepareOnly ? { status: "NOT_RUN", checks: [], blockers: [] } : verificationDecision({ target: preview.root, id: task.id, checksOnly: true });
    const cached = !options.prepareOnly && report.status === "PASSED";
    if (!cached && !options.prepareOnly) {
      // Once grouped execution starts, any outcome (including receipt/storage
      // errors before a report exists) can leave inherited check children.
      // Keep ownership until the group exits or its supervisor cleans it.
      retainPreviewLock = ownsExecutorGroup();
      report = runVerification({ target: preview.root, id: task.id, onProgress: options.onProgress, deadline: options.deadline });
    }
    const current = analyzeChatChanges(options);
    let requirementsCurrent = false;
    try { requirementsCurrent = requirements(sourceTask(options.left)) === requirementHashes.left && requirements(sourceTask(options.right)) === requirementHashes.right; }
    catch { /* Missing or unreadable requirements cannot reuse a passing check. */ }
    if (current.evidence.candidate_fingerprint !== analysis.evidence.candidate_fingerprint || !requirementsCurrent || deliveryDigest(deliveryCandidate(preview.root)) !== deliveryDigest(previewCandidate)) return { ...base, status: "STALE", preview_root: preview.root, verification_task_id: task.id, local_checks: { ...summary(report), status: "STALE" }, cached: false, next_action: "A source task, its requirements, or the combined candidate changed during verification. Recompare the current task snapshots and rerun combined checks before delivery." };
    if (options.prepareOnly) return { ...base, status: "PREPARED", preview_root: preview.root, preview_head: preview.head, verification_task_id: task.id, candidate_fingerprint: analysis.evidence.candidate_fingerprint, preview_fingerprint: preview.fingerprint, local_checks: summary(report), cached: false, verification_required: true, next_action: "This immutable intermediate preview has no passing-check claim. Include the remaining task snapshots and verify the final full combined candidate before delivery." };
    const delivery = verificationDecision({ target: preview.root, id: task.id });
    return { ...base, status: report.status === "PASSED" ? "SYNCED" : "CHECKS_FAILED", preview_root: preview.root, preview_head: preview.head, verification_task_id: task.id, candidate_fingerprint: analysis.evidence.candidate_fingerprint, preview_fingerprint: preview.fingerprint, local_checks: summary(report), delivery_verification: summary(delivery), cached, next_action: report.status === "PASSED" ? "Combined local checks passed for these exact task snapshots and requirements. Keep each task branch and MR separate; complete any remaining review or external obligations before delivery." : "Repair the failing behavior or restore the configured check prerequisites in the owning task, then recompare and rerun combined verification." };
  } catch (error) {
    return { ...base, status: "VERIFICATION_UNAVAILABLE", ...(preview ? { preview_root: preview.root } : {}), local_checks: { status: "BLOCKED", checks: [], blockers: [error.message] }, next_action: "Preserve both task branches and restore the reported local verification prerequisite; retry without changing user authority or weakening the pinned checks." };
  } finally {
    try {
      if (lockOwner && !retainPreviewLock) controlMutation(target, () => {
        try {
          const current = readOwnedMarker(preview.lock);
          if (current.nonce === lockOwner.nonce && current.pid === lockOwner.pid) fs.unlinkSync(preview.lock);
        } catch (error) { if (error.code !== "ENOENT") throw error; }
      });
    } finally { restoreGitEnvironment?.(); }
  }
}
