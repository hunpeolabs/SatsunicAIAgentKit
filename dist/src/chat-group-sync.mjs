import path from "node:path";
import { analyzeChatChanges } from "./chat-change-analysis.mjs";
import { syncChatChanges, chatSyncRequirementFingerprint, canonicalChatSyncTarget } from "./chat-sync.mjs";

function baselineSources({ target, workspaces, deadline }) {
  const snapshots = new Map();
  let targetHead;
  for (let index = 1; index < workspaces.length; index++) {
    if (deadline != null && Date.now() >= deadline) throw new Error("Combined task inspection reached its time budget.");
    const analysis = analyzeChatChanges({ target, left: workspaces[0], right: workspaces[index] });
    if (analysis.merge.status === "NOT_RUN") throw new Error(analysis.evidence.reason ?? analysis.next_action);
    if (targetHead != null && targetHead !== analysis.evidence.target_head) throw new Error("Integration target changed during group inspection.");
    targetHead = analysis.evidence.target_head;
    for (const [workspace, snapshot] of [[workspaces[0], analysis.evidence.left], [workspaces[index], analysis.evidence.right]]) {
      const value = { task_id: workspace.task_id, execution_root: snapshot.execution_root, fingerprint: snapshot.fingerprint, requirements: chatSyncRequirementFingerprint(workspace) };
      const previous = snapshots.get(workspace.execution_root);
      if (previous && (previous.fingerprint !== value.fingerprint || previous.requirements !== value.requirements)) throw new Error("Original task changed during group inspection.");
      snapshots.set(workspace.execution_root, value);
    }
  }
  return { target_head: targetHead, snapshots: [...snapshots.values()] };
}
function sameSources(left, right) {
  return left.target_head === right.target_head && left.snapshots.length === right.snapshots.length && left.snapshots.every(source => right.snapshots.some(peer => peer.execution_root === source.execution_root && peer.fingerprint === source.fingerprint && peer.requirements === source.requirements));
}

/** Check all active task changes together. Intermediate pair previews only
 * materialize immutable trees; configured checks run on the final aggregate. */
export function syncChatGroup(options = {}) {
  let target = path.resolve(options.target ?? process.cwd());
  const workspaces = options.workspaces;
  const base = { schema_version: 1, aggregate: true, human_required: false, source_branches_mutated: false, remote_mutated: false, separate_merge_requests: true };
  if (!Array.isArray(workspaces) || workspaces.length < 2 || new Set(workspaces.map(workspace => workspace?.execution_root)).size !== workspaces.length || new Set(workspaces.map(workspace => workspace?.task_id)).size !== workspaces.length) return { ...base, status: "UNKNOWN", local_checks: { status: "NOT_RUN", checks: [], blockers: ["Aggregate synchronization needs at least two distinct owned task workspaces."] } };
  const stages = [];
  let baseline;
  try {
    target = canonicalChatSyncTarget({ target, workspaces, deadline: options.deadline });
    baseline = baselineSources({ target, workspaces, deadline: options.deadline });
    let accumulated = workspaces[0];
    let result;
    for (let index = 1; index < workspaces.length; index++) {
      if (options.deadline != null && Date.now() >= options.deadline) return { ...base, status: "VERIFICATION_UNAVAILABLE", workspaces_count: workspaces.length, source_snapshots: baseline.snapshots, stages, local_checks: { status: "BLOCKED", checks: [], blockers: ["Combined task synchronization reached its time budget."] }, next_action: "Resume aggregate verification for the current exact task snapshots; no developer decision is needed." };
      result = syncChatChanges({ target, left: accumulated, right: workspaces[index], prepareOnly: index < workspaces.length - 1, onProgress: options.onProgress, deadline: options.deadline });
      stages.push({ status: result.status, preview_root: result.preview_root ?? null, verification_task_id: result.verification_task_id ?? null, preview_fingerprint: result.preview_fingerprint ?? null, included_task_ids: workspaces.slice(0, index + 1).map(workspace => workspace.task_id) });
      if (!["PREPARED", "SYNCED"].includes(result.status)) break;
      accumulated = { execution_root: result.preview_root, base_commit: workspaces[0].base_commit ?? workspaces[0].base_ref ?? "HEAD", task_id: result.verification_task_id, branch: null };
    }
    let current;
    try { current = baselineSources({ target, workspaces, deadline: options.deadline }); }
    catch { current = null; }
    if (!current || !sameSources(baseline, current)) return { ...base, status: "STALE", workspaces_count: workspaces.length, source_snapshots: baseline.snapshots, stages, preview_root: result?.preview_root ?? null, verification_task_id: result?.verification_task_id ?? null, local_checks: { ...(result?.local_checks ?? {}), status: "STALE" }, cached: false, next_action: "An original task, its requirements or the integration target changed during aggregate verification. Recompare all original task snapshots and check their full combined result again." };
    return { ...result, ...base, workspaces_count: workspaces.length, source_snapshots: baseline.snapshots, stages };
  } catch (error) {
    return { ...base, status: "UNKNOWN", workspaces_count: workspaces.length, stages, local_checks: { status: "NOT_RUN", checks: [], blockers: [error.message] }, next_action: "Restore readable current task snapshots and retry aggregate synchronization automatically; preserve every task branch and MR." };
  }
}
