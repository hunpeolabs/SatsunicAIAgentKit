import { assertTaskWorkspaceTarget, hasSymlinkComponent, sameFilesystemPath } from "./paths.mjs";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { controlEvents, controlMutation } from "./managed-control.mjs";
import { deliveryId, deliveryDigest, deliveryScopeSnapshot, readDeliveryJson } from "./delivery-evidence.mjs";
import { validateChatWorkspace } from "./chat-workspace.mjs";

// Association is stored in the existing host-controlled Git store, never in a
// repository-wide "latest task" file. Session IDs are identifiers, not credentials.
function identity(target, adapter, sessionId) {
  if (!["codex", "claude"].includes(adapter)) throw new Error("Unsupported chat host.");
  if (typeof sessionId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(sessionId)) throw new Error("Invalid host session identity.");
  const root = fs.realpathSync(path.resolve(target));
  return { root, adapter, session_id: sessionId, session_key: deliveryDigest({ root, adapter, sessionId }) };
}
function latest(events, key) { return events.filter(e => e.type === "chat.session" && e.session_key === key).at(-1); }
function currentSessions(events) { return [...new Map(events.filter(event => event.type === "chat.session").map(event => [event.session_key, event])).values()]; }
function uniqueSession(sessions) {
  if (sessions.length > 1) throw new Error("Host session has ambiguous workspace bindings; existing ownership must be recovered before continuing.");
  return sessions[0] ?? null;
}
function sessionData(value) {
  const { root, adapter, session_id, session_key, task_id, status, tool_observed, initial_content, workspace, execution_root, read_only } = value;
  return { root, adapter, session_id, session_key, task_id, status, tool_observed, initial_content, ...(read_only != null ? { read_only } : {}), ...(workspace ? { workspace, execution_root } : {}) };
}
function archivedCompleteSession(session) {
  const workspace = session.workspace;
  if (session.status !== "COMPLETE" || !workspace || workspace.task_id !== session.task_id || workspace.session_key !== session.session_key || workspace.origin_root !== session.root || session.execution_root !== workspace.execution_root || workspace.schema_version !== 1 || !/^[a-f0-9]{64}$/.test(workspace.session_key ?? "") || !/^[a-f0-9]{40,64}$/.test(workspace.base_commit ?? "")) return null;
  deliveryId(session.task_id);
  const relative = `.ai-agent-kit/worktrees/${session.task_id}-${session.session_key.slice(0, 12)}`;
  if (workspace.execution_root !== path.join(session.root, relative) || workspace.branch !== `hunpeolabs/chat-${session.task_id}-${session.session_key.slice(0, 12)}` || hasSymlinkComponent(session.root, relative)) return null;
  try { fs.lstatSync(workspace.execution_root); return null; }
  catch (error) { if (error.code !== "ENOENT") return null; }
  const identify = value => {
    const { origin_root, execution_root, branch, base_ref, base_commit, task_id, session_key, common_git_dir } = value;
    return { origin_root, execution_root, branch, base_ref, base_commit, task_id, session_key, common_git_dir };
  };
  const recorded = controlEvents(session.root, "chat.workspace").filter(event => event.workspace?.task_id === session.task_id && event.workspace?.session_key === session.session_key && event.workspace?.origin_root === session.root).at(-1)?.workspace;
  if (!recorded || deliveryDigest(identify(recorded)) !== deliveryDigest(identify(workspace))) return null;
  const units = [...new Map(controlEvents(session.root, "delivery.unit").filter(event => event.unit?.task_id === session.task_id).map(event => [event.unit.id, event.unit])).values()];
  const unit = units.length === 1 ? units[0] : null;
  const expected = unit?.head_commit ?? unit?.pushed_commit ?? unit?.prepared_commit;
  const owner = { origin_root: session.root, execution_root: workspace.execution_root, session_key: session.session_key, branch: workspace.branch };
  if (!unit?.chat_workspace || !["MERGED", "CLOSED"].includes(unit.status) || !/^[a-f0-9]{40,64}$/.test(expected ?? "") || unit.branch !== workspace.branch || unit.worktree !== workspace.execution_root || unit.chat_session_key !== session.session_key || deliveryDigest(unit.chat_workspace) !== deliveryDigest(owner)) return null;
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_NO_REPLACE_OBJECTS: "1" };
  for (const name of Object.keys(env)) if (/^GIT_/i.test(name) && !["GIT_OPTIONAL_LOCKS", "GIT_NO_REPLACE_OBJECTS"].includes(name)) delete env[name];
  const git = args => spawnSync("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: session.root, env, encoding: "utf8", timeout: 5000, maxBuffer: 65536, shell: false });
  const common = git(["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (common.error || common.status !== 0 || !sameFilesystemPath(common.stdout.trim(), workspace.common_git_dir)) return null;
  const marker = `ai-agent-kit/chat-workspaces/${deliveryDigest({ origin_root: session.root, task_id: session.task_id, session_key: session.session_key })}.json`;
  if (deliveryDigest(readDeliveryJson(workspace.common_git_dir, marker)) !== deliveryDigest(identify(workspace))) return null;
  const ancestry = git(["merge-base", "--is-ancestor", workspace.base_commit, expected]);
  if (ancestry.error || ancestry.status !== 0) return null;
  const branch = git(["for-each-ref", "--format=%(objectname)", `refs/heads/${workspace.branch}`]);
  if (branch.error || branch.status !== 0 || branch.stdout.trim() && branch.stdout.trim() !== expected) return null;
  // Project the current chat as idle while its exact completed binding and
  // delivery history remain intact. Never recreate or delete historical work.
  const { workspace: archivedWorkspace, execution_root: archivedRoot, read_only: archivedReadOnly, ...current } = session;
  return { ...current, task_id: null, status: "IDLE", tool_observed: false, initial_content: deliveryDigest(deliveryScopeSnapshot(session.root)), archived_task_id: session.task_id };
}
export function inspectChatSession({ target, adapter, sessionId }) {
  const key = identity(target, adapter, sessionId);
  const events = controlEvents(key.root, "chat.session");
  const direct = latest(events, key.session_key);
  if (direct) {
    const archived = archivedCompleteSession(direct);
    if (archived) return archived;
    if (direct.workspace) validateChatWorkspace({ target: direct.root, workspace: direct.workspace });
    return direct;
  }
  // Preserve historical keys and path spelling. A native filesystem alias may
  // resume only one exact host session at its origin or registered workspace.
  // Identical host IDs in another checkout never select a latest task.
  const owned = uniqueSession(currentSessions(events).filter(event => event.adapter === adapter && event.session_id === sessionId && (sameFilesystemPath(event.root, key.root) || event.workspace && event.execution_root === event.workspace.execution_root && sameFilesystemPath(event.execution_root, key.root))));
  if (!owned) return null;
  const archived = archivedCompleteSession(owned);
  if (archived) return archived;
  if (owned.workspace) validateChatWorkspace({ target: owned.root, workspace: owned.workspace });
  return owned;
}
export function startChatSession({ target, adapter, sessionId }) {
  const key = identity(target, adapter, sessionId);
  const owned = inspectChatSession({ target, adapter, sessionId });
  if (owned) return owned;
  const registered = controlMutation(key.root, (events, append) => {
    const previous = latest(events, key.session_key);
    if (previous) return previous; // resume/compact never clears binding or attempts
    // Concurrent SessionStart calls with different native path spelling must
    // converge on the existing origin binding without replacing its key.
    const aliased = uniqueSession(currentSessions(events).filter(event => event.adapter === adapter && event.session_id === sessionId && sameFilesystemPath(event.root, key.root)));
    if (aliased) return aliased;
    const session = { ...key, task_id: null, status: "IDLE", tool_observed: false, initial_content: deliveryDigest(deliveryScopeSnapshot(key.root)) };
    append("chat.session", session);
    return session;
  });
  if (registered.workspace) validateChatWorkspace({ target: registered.root, workspace: registered.workspace });
  return registered;
}
export function chatSessionFromEnvironment(target, env = process.env) {
  const explicit = env.AAK_HOST_SESSION_ID || env.AAK_HOST_ADAPTER;
  if (explicit) {
    const session = inspectChatSession({ target, adapter: env.AAK_HOST_ADAPTER, sessionId: env.AAK_HOST_SESSION_ID });
    if (!session) throw new Error("Host SessionStart binding is unavailable.");
    return session;
  }
  if (env.CODEX_THREAD_ID) {
    // Optional native detection must preserve the router's non-Git discovery
    // support. Explicit AAK bindings above still fail closed on setup errors.
    const git = spawnSync("git", ["rev-parse", "--git-dir"], { cwd: target, encoding: "utf8", timeout: 5000 });
    if (git.status !== 0) return null;
    return inspectChatSession({ target, adapter: "codex", sessionId: env.CODEX_THREAD_ID });
  }
  return null;
}
export function assertChatTaskAccess({ target, id, session, forMutation = false }) {
  if (!session) return;
  deliveryId(id);
  session = latest(controlEvents(target, "chat.session"), session.session_key) ?? session;
  for (const other of controlEvents(target, "chat.binding")) {
    if (other.root === session.root && other.task_id === id && other.session_key !== session.session_key) throw new Error("Task belongs to another conversation. Resume that conversation instead.");
  }
  if (session.task_id && session.task_id !== id && session.status !== "COMPLETE") throw new Error("Conversation already has a task. Continue it; do not replace its recovery state.");
  const current = new Map(controlEvents(target, "chat.session").map(e => [e.session_key, e]));
  if (forMutation && !session.task_id && [...current.values()].some(e => e.root === session.root && e.session_key !== session.session_key && e.task_id && !e.read_only && !["COMPLETE", "INTERRUPTED"].includes(e.status))) throw new Error("Start this conversation's task through the work router; its workspace is prepared automatically. No developer decision is needed.");
  if (forMutation && [...current.values()].some(e => (e.execution_root ?? e.root) === (session.execution_root ?? session.root) && e.session_key !== session.session_key && e.task_id && !e.read_only && !["COMPLETE", "INTERRUPTED"].includes(e.status))) throw new Error("Start this conversation's task through the work router; it prepares a separate workspace automatically. Another conversation's task and files stay intact.");
}
export function bindChatTask({ target, id, session, workspace }) {
  if (!session) return null;
  const key = identity(session.root, session.adapter, session.session_id);
  deliveryId(id);
  const executionRoot = workspace?.execution_root ?? (session.task_id === id ? session.execution_root : null) ?? key.root;
  if (workspace) {
    validateChatWorkspace({ target: key.root, workspace });
    if (workspace.task_id !== id || workspace.session_key !== key.session_key || workspace.origin_root !== key.root) throw new Error("Chat workspace belongs to another task or conversation.");
  }
  const task = readDeliveryJson(executionRoot, `.ai-agent-kit/runtime/tasks/${id}.json`);
  const readOnly = Boolean(task.workflow_routing?.constraints?.read_only);
  assertTaskWorkspaceTarget(executionRoot, task.workflow_routing);
  return controlMutation(key.root, (events, append) => {
    const current = latest(events, key.session_key);
    if (!current) throw new Error("Host session is not registered.");
    if (current.task_id && current.task_id !== id && current.status !== "COMPLETE") throw new Error("Conversation task cannot be replaced.");
    if (events.some(e => e.type === "chat.binding" && e.root === key.root && e.task_id === id && e.session_key !== key.session_key)) throw new Error("Task belongs to another conversation.");
    const sessions = new Map(events.filter(e => e.type === "chat.session").map(e => [e.session_key, e]));
    for (const other of sessions.values()) {
      if (other.session_key === key.session_key || !other.task_id) continue;
      if (other.task_id === id) throw new Error("Task belongs to another conversation.");
      if (!readOnly && !other.read_only && (other.execution_root ?? other.root) === executionRoot && !["COMPLETE", "INTERRUPTED"].includes(other.status)) throw new Error("Another conversation owns this workspace. Start a new task through the work router to prepare its isolated workspace automatically.");
    }
    const prior = sessionData(current);
    if (current.task_id !== id) { delete prior.workspace; delete prior.execution_root; }
    const next = { ...prior, ...(workspace ? { workspace, execution_root: executionRoot } : {}), read_only: readOnly, task_id: id, status: "ACTIVE" };
    if (!events.some(e => e.type === "chat.binding" && e.root === key.root && e.task_id === id)) append("chat.binding", { ...key, task_id: id });
    append("chat.session", next);
    return next;
  });
}
export function updateChatSession({ target, adapter, sessionId, action }) {
  const registered = inspectChatSession({ target, adapter, sessionId });
  const key = identity(registered?.root ?? target, adapter, sessionId);
  return controlMutation(key.root, (events, append) => {
    const current = latest(events, key.session_key);
    if (!current) throw new Error("Host session is not registered.");
    const next = sessionData(registered?.archived_task_id === current.task_id ? registered : current);
    if (action === "tool") next.tool_observed = true;
    else if (action === "interrupt") { if (next.status !== "COMPLETE") next.status = "INTERRUPTED"; }
    else if (action === "complete") next.status = "COMPLETE";
    else throw new Error("Unknown chat lifecycle action.");
    append("chat.session", next);
    return next;
  });
}
export function resolveChatTask({ target, adapter, event, legacyId }) {
  if (!event?.session_id) {
    if (legacyId) return { id: deliveryId(legacyId), session: null, target };
    throw new Error("Host did not provide a session identity.");
  }
  const session = inspectChatSession({ target, adapter, sessionId: event.session_id });
  if (!session) {
    if (legacyId) return { id: deliveryId(legacyId), session: null, target };
    throw new Error("Host SessionStart did not register this conversation.");
  }
  const allowedRoots = [session.root, session.execution_root].filter(Boolean);
  if (event?.cwd && !allowedRoots.some(root => sameFilesystemPath(root, event.cwd))) throw new Error("Hook workspace differs from its execution root.");
  if (session.workspace) validateChatWorkspace({ target: session.root, workspace: session.workspace });
  if (legacyId && legacyId !== session.task_id) throw new Error("Environment task conflicts with the host conversation binding.");
  return { id: session.task_id, session, target: session.execution_root ?? session.root };
}
