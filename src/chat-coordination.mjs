import path from "node:path";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { controlEvents, controlMutation } from "./managed-control.mjs";
import { inspectChatWorkspaces } from "./chat-workspace.mjs";
import { analyzeChatChanges, planChatMergeRequests } from "./chat-change-analysis.mjs";
import { syncChatChanges } from "./chat-sync.mjs";
import { syncChatGroup } from "./chat-group-sync.mjs";

// Cheap intent notification before edits; exact snapshots/combined checks run at
// handoff. This avoids a repository scan for every tool invocation.
export function noteChatEdit({ target, session, event }) {
  if (!session?.workspace) return null;
  const input = event.tool_input ?? {};
  const candidates = event.tool_name === "apply_patch"
    ? [...String(input.command ?? input.patch ?? "").matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm)].map(match => match[1])
    : [input.file_path, input.path, input.notebook_path, ...(input.edits ?? []).map(edit => edit.file_path ?? edit.path)].filter(value => typeof value === "string");
  const currentFiles = [...new Set(candidates.map(value => path.relative(session.execution_root, path.resolve(event.cwd ?? session.root, value)).replaceAll("\\", "/")))].filter(value => value && value !== ".." && !value.startsWith("../")).sort();
  if (!currentFiles.length) return null;
  return controlMutation(target, (events, append) => {
    const units = new Map();
    for (const entry of events.filter(entry => entry.type === "delivery.unit" && entry.unit?.task_id)) {
      if (!units.has(entry.unit.task_id)) units.set(entry.unit.task_id, new Map());
      units.get(entry.unit.task_id).set(entry.unit.id, entry);
    }
    const terminal = new Map([...units].filter(([, entries]) => [...entries.values()].every(entry => ["CLOSED", "MERGED"].includes(entry.unit.status))).map(([id, entries]) => [id, Math.max(...[...entries.values()].map(entry => entry.sequence))]));
    const edits = events.filter(entry => entry.type === "chat.edit" && entry.root === session.root);
    const previous = edits.filter(entry => entry.session_key === session.session_key && entry.task_id === session.task_id).at(-1);
    const files = [...new Set([...currentFiles, ...(previous?.files ?? [])])].sort();
    if (!previous || previous.sequence <= (terminal.get(session.task_id) ?? -1) || JSON.stringify(previous.files) !== JSON.stringify(files)) append("chat.edit", { root: session.root, session_key: session.session_key, task_id: session.task_id, files });
    const peers = [...new Map(edits.filter(entry => entry.session_key !== session.session_key && entry.task_id !== session.task_id).map(entry => [entry.task_id, entry])).values()].filter(entry => entry.sequence > (terminal.get(entry.task_id) ?? -1) && entry.files.some(file => files.includes(file)));
    if (!peers.length) return null;
    const resumed = peers.filter(entry => terminal.has(entry.task_id)).map(entry => [entry.task_id, terminal.get(entry.task_id)]).sort(([left], [right]) => left.localeCompare(right));
    const key = JSON.stringify({ files, peers: peers.map(entry => entry.task_id).sort(), ...(resumed.length ? { resumed } : {}) });
    if (events.some(entry => entry.type === "chat.coordination.notice" && entry.session_key === session.session_key && entry.key === key)) return null;
    append("chat.coordination.notice", { session_key: session.session_key, key });
    return `Other task changes touch ${files.join(", ")}: ${peers.map(entry => entry.task_id).join(", ")}. Continue in your own task workspace. Compare the actual function/contract changes with chats compare, synchronize compatible changes and run combined checks before delivery. Keep separate branches/MRs. Do not ask the developer merely because files overlap.`;
  });
}

function retirementGit(root, env) {
  return args => spawnSync("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: root, env, encoding: "utf8", timeout: 5000, maxBuffer: 8 * 1024 * 1024, shell: false });
}

function retirementProbe(workspace, env) {
  try {
    // Do not inspect a replacement/symlinked worktree or invoke a project filter
    // merely to decide whether an old peer can disappear from coordination.
    if (fs.realpathSync(workspace.execution_root) !== path.resolve(workspace.execution_root)) return null;
    const git = retirementGit(workspace.execution_root, env);
    const filters = git(["config", "--null", "--name-only", "--get-regexp", "^filter\\..*\\.(clean|smudge|process|required)$"]);
    if (filters.error || ![0, 1].includes(filters.status) || filters.stdout.trim()) return null;
    // Submodules have their own configuration and raw worktree bytes. Do not
    // recurse into their filters or treat an uninitialized gitlink as proof
    // that all source state is safely historical. Index flags that suppress
    // ordinary dirty reporting likewise cannot prove raw source is unchanged.
    const entries = git(["ls-files", "-v", "--stage", "-z"]);
    if (entries.error || entries.status !== 0 || entries.stdout.split("\0").filter(Boolean).some(entry => !entry.startsWith("H ") || entry.startsWith("H 160000 "))) return null;
    return git;
  } catch { return null; }
}

function branchRefs(target, env) {
  const result = retirementGit(target, env)(["for-each-ref", "--format=%(refname)%00%(objectname)", "refs/heads/"]);
  if (result.error || result.status !== 0) return null;
  const refs = new Map();
  for (const line of result.stdout.split(/\r?\n/).filter(Boolean)) {
    const [name, commit] = line.split("\0");
    if (!name?.startsWith("refs/heads/") || !/^[a-f0-9]{40,64}$/.test(commit ?? "")) return null;
    refs.set(name.slice(11), commit);
  }
  return refs;
}

function workspaceAbsent(root) {
  try { fs.lstatSync(root); return false; }
  catch (error) { return error.code === "ENOENT"; }
}

function retirementState(workspace, git) {
  try {
    const result = git(["status", "--porcelain=v2", "--branch", "--untracked-files=all"]);
    if (result.error || result.status !== 0) return null;
    const lines = result.stdout.split(/\r?\n/).filter(Boolean);
    const head = lines.find(line => line.startsWith("# branch.oid "))?.slice(13);
    const branch = lines.find(line => line.startsWith("# branch.head "))?.slice(14);
    if (!/^[a-f0-9]{40,64}$/.test(head ?? "") || branch !== workspace.branch) return null;
    return { head, clean: lines.every(line => line.startsWith("# ")) };
  } catch { return null; }
}

function alreadyIntegrated(workspace, git, state, refs) {
  if (!state?.clean || refs.get(workspace.branch) !== state.head) return false;
  const destination = refs.get(workspace.base_ref) ?? (/^[a-f0-9]{40,64}$/.test(workspace.base_ref ?? "") ? workspace.base_ref : null);
  if (!destination) return false;
  try { return git(["merge-base", "--is-ancestor", state.head, destination]).status === 0; }
  catch { return false; }
}

export function activeChatWorkspaces({ target, deadline }) {
  // The shared-store readers also launch Git. Scope sanitization to this fully
  // synchronous inspection so inherited repository/index overrides cannot make
  // its store lookup or retirement decision inspect another checkout.
  const previous = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^GIT_/i.test(key)));
  for (const key of Object.keys(process.env)) if (/^GIT_/i.test(key)) delete process.env[key];
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_NO_REPLACE_OBJECTS: "1" };
  try {
    const delivered = new Map(controlEvents(target, "delivery.unit").map(event => [event.unit.task_id, event.unit]));
    const refs = branchRefs(target, env);
    return inspectChatWorkspaces({ target }).filter(workspace => {
      if (!refs || deadline != null && Date.now() >= deadline) return true;
      const unit = delivered.get(workspace.task_id);
      const terminal = ["MERGED", "CLOSED"].includes(unit?.status);
      const branchHead = refs.get(workspace.branch);
      if (terminal) {
        const expected = unit.head_commit ?? unit.pushed_commit ?? unit.prepared_commit;
        // A fully removed terminal task stays historical. A dangling symlink,
        // replacement directory or surviving branch is not proof of absence.
        if (!branchHead && workspaceAbsent(workspace.execution_root)) return false;
        if (expected && branchHead === expected && workspaceAbsent(workspace.execution_root)) return false;
      }
      const git = retirementProbe(workspace, env);
      if (!git) return true;
      const state = retirementState(workspace, git);
      if (!state || !state.clean || branchHead !== state.head) return true;
      const expected = unit?.head_commit ?? unit?.pushed_commit ?? unit?.prepared_commit;
      if (terminal && expected === state.head) return false;
      return !alreadyIntegrated(workspace, git, state, refs);
    });
  } finally {
    for (const key of Object.keys(process.env)) if (/^GIT_/i.test(key)) delete process.env[key];
    Object.assign(process.env, previous);
  }
}

export function coordinateChatTask({ session, onProgress, deadline }) {
  if (!session?.workspace) return null;
  const prerequisites = (reason, remaining = [], results = []) => ({ status: "INSPECTION_REQUIRED", reason_code: reason, resumable: true, repair_required: false, human_required: false, merge_ready: false, remaining_task_ids: remaining, results: results.map(({ input, ...result }) => result), next_action: `The bounded automatic coordination budget expired. Resume full coordination with node .ai/scripts/kit.mjs chats coordinate --id ${session.task_id} before delivery; continue unrelated work. No developer decision is needed.` });
  if (deadline != null && Date.now() >= deadline) return prerequisites("TIME_BUDGET_EXHAUSTED", [session.task_id]);
  const target = session.root;
  const peers = activeChatWorkspaces({ target, deadline }).filter(workspace => workspace.task_id !== session.task_id && workspace.execution_root !== session.execution_root);
  const results = [];
  const changedWorkspaces = new Map([[session.workspace.task_id, session.workspace]]);
  // A hook deadline bounds automatic handoff work. Explicit coordination can
  // resume the full group; peer count never permits dropping interactions.
  if (deadline != null && Date.now() >= deadline) return prerequisites("TIME_BUDGET_EXHAUSTED", peers.map(peer => peer.task_id));
  for (const [index, peer] of peers.entries()) {
    if (deadline != null && Date.now() >= deadline) return prerequisites("TIME_BUDGET_EXHAUSTED", peers.slice(index).map(entry => entry.task_id), results);
    const ordered = [peer, session.workspace].sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) || a.task_id.localeCompare(b.task_id));
    const input = { target, left: ordered[0], right: ordered[1] };
    try {
      const analysis = analyzeChatChanges(input);
      if (analysis.merge.status === "NOT_RUN") {
        results.push({ peer_task_id: peer.task_id, status: "INSPECTION_REQUIRED", analysis, reason: analysis.evidence.reason ?? analysis.next_action, human_required: false });
        continue;
      }
      const shared = new Set(analysis.evidence.identical_shared_additions ?? []);
      const leftChanges = analysis.files.left.filter(file => !shared.has(file.path));
      const rightChanges = analysis.files.right.filter(file => !shared.has(file.path));
      if (!leftChanges.length || !rightChanges.length) continue;
      if (deadline != null && Date.now() >= deadline) return prerequisites("TIME_BUDGET_EXHAUSTED", peers.slice(index).map(entry => entry.task_id), results);
      const mrPlan = planChatMergeRequests(input);
      changedWorkspaces.set(peer.task_id, peer);
      results.push({ peer_task_id: peer.task_id, analysis, sync: null, merge_request_plan: mrPlan, input });
    } catch (error) {
      results.push({ peer_task_id: peer.task_id, status: "INSPECTION_REQUIRED", reason: error.message, human_required: false });
    }
  }
  const ordered = [...changedWorkspaces.values()].sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) || a.task_id.localeCompare(b.task_id));
  if (deadline != null && Date.now() >= deadline) return prerequisites("TIME_BUDGET_EXHAUSTED", ordered.map(workspace => workspace.task_id), results.map(({ input, ...result }) => result));
  let aggregate = null;
  if (ordered.length > 2) aggregate = syncChatGroup({ target, workspaces: ordered, onProgress, deadline });
  else for (const result of results) if (result.input) {
    if (deadline != null && Date.now() >= deadline) return prerequisites("TIME_BUDGET_EXHAUSTED", [result.peer_task_id], results);
    result.sync = syncChatChanges({ ...result.input, onProgress, deadline });
  }
  for (const result of results) delete result.input;
  const repair = results.some(result => ["AUTO_REPAIR_REQUIRED", "CHECKS_FAILED"].includes(result.sync?.status)) || ["AUTO_REPAIR_REQUIRED", "CHECKS_FAILED"].includes(aggregate?.status);
  const pending = results.some(result => result.status === "INSPECTION_REQUIRED" || result.sync && result.sync.status !== "SYNCED") || aggregate && aggregate.status !== "SYNCED";
  const details = results.filter(result => ["AUTO_REPAIR_REQUIRED", "CHECKS_FAILED"].includes(result.sync?.status)).map(result => `Task ${result.peer_task_id}: ${[...(result.sync.affected_files ?? []), ...(result.sync.local_checks?.checks ?? []).filter(check => check.required && check.status !== "PASSED").map(check => `${check.id}=${check.status}`)].join(", ") || result.sync.status}`).join("; ");
  const aggregateDetail = aggregate ? ` Combined tasks ${ordered.map(workspace => workspace.task_id).join(", ")}: ${aggregate.status}; ${(aggregate.local_checks?.checks ?? []).filter(check => check.required && check.status !== "PASSED").map(check => `${check.id}=${check.status}`).join(", ")}.` : "";
  const report = { status: repair ? "AUTO_REPAIR_REQUIRED" : pending ? "INSPECTION_REQUIRED" : "CURRENT", repair_required: repair, human_required: false, merge_ready: !repair && !pending, results, ...(aggregate ? { aggregate } : {}), next_action: repair ? `${details}${aggregateDetail}. Repair the conflicting or failing behavior in the owning task workspace, preserving both task requirements; retry comparison and checks. Ask only for contradictory requirements, missing authority or exhausted bounded repair.` : pending ? "Resolve the reported inspection/check prerequisites automatically and recompare before delivery; preserve separate task branches and MR diffs." : "Continue with separate task branches/MRs; source changes require fresh coordination and normal integration checks." };
  controlMutation(target, (_, append) => append("chat.coordination", { task_id: session.task_id, session_key: session.session_key, status: report.status, peers: results.map(result => result.peer_task_id), human_required: false }));
  return report;
}
