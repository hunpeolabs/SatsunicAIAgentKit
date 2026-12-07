import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { controlEvents, controlMutation } from "./managed-control.mjs";
import { deliveryDigest, deliveryId, deliveryFile, readDeliveryFile, readDeliveryJson } from "./delivery-evidence.mjs";
import { sameFilesystemPath } from "./paths.mjs";
import { loadScaffoldFiles } from "./assets.mjs";

const SCAFFOLD_DIRECTORIES = [".ai", ".agents", ".claude", ".codex", ".cursor", ".windsurf", ".cline", ".continue", ".amazonq", ".junie"];
const SCAFFOLD_FILES = ["AGENTS.md", "CLAUDE.md", ".mcp.json", ".cursorrules", ".windsurfrules", ".clinerules"];
const SKIP_PARTS = new Set(["local", "generated", "node_modules", ".git", ".ai-agent-kit", "__pycache__", ".codegraph", ".cocoindex_code"]);
const MAX_SCAFFOLD_FILES = 20_000;
const MAX_SCAFFOLD_BYTES = 64 * 1024 * 1024;
const MAX_FILE_BYTES = 2 * 1024 * 1024;

function git(root, args, { optional = false } = {}) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith("GIT_")) delete env[key];
  const result = spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", ...args], { cwd: root, env, encoding: "utf8", timeout: 120_000, maxBuffer: 8 * 1024 * 1024 });
  if (result.error || result.status !== 0) {
    if (optional) return null;
    throw new Error(`Chat workspace Git operation failed: ${(result.error?.message ?? result.stderr ?? "unknown failure").trim().slice(0, 1500)}`);
  }
  return result.stdout.trim();
}

function noSymlinksWithin(root, value) {
  const relative = path.relative(root, value);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error("Chat workspace path escapes its origin repository.");
  let current = root;
  for (const part of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try { if (fs.lstatSync(current).isSymbolicLink()) throw new Error("Chat workspace paths cannot contain symbolic links."); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
}

function repository(target) {
  const root = fs.realpathSync(path.resolve(target));
  const top = fs.realpathSync(git(root, ["rev-parse", "--show-toplevel"]));
  if (!sameFilesystemPath(root, top)) throw new Error("Chat workspace provisioning requires the repository root.");
  const commonPath = path.resolve(root, git(root, ["rev-parse", "--git-common-dir"]));
  if (fs.lstatSync(commonPath).isSymbolicLink()) throw new Error("Unsafe chat workspace Git control directory.");
  return { root, common: fs.realpathSync(commonPath) };
}

function scaffoldSnapshot(root) {
  const files = [];
  const allowed = new Set(loadScaffoldFiles().keys());
  for (const directory of SCAFFOLD_DIRECTORIES) noSymlinksWithin(root, path.join(root, directory));
  let bytes = 0;
  function add(relative) {
    const source = path.join(root, relative);
    noSymlinksWithin(root, source);
    const stat = fs.lstatSync(source);
    if (stat.isSymbolicLink()) throw new Error(`Installed kit scaffold cannot contain symbolic links: ${relative}`);
    if (!stat.isFile()) throw new Error(`Installed kit scaffold must contain regular files: ${relative}`);
    if (!allowed.has(relative.replaceAll("\\", "/"))) return;
    if (stat.size > MAX_FILE_BYTES || files.length >= MAX_SCAFFOLD_FILES || bytes + stat.size > MAX_SCAFFOLD_BYTES) throw new Error("Installed kit scaffold exceeds the chat workspace copy budget.");
    const fd = fs.openSync(source, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    let content;
    try {
      const observed = fs.fstatSync(fd);
      if (!observed.isFile() || observed.ino !== stat.ino || observed.dev !== stat.dev || observed.size !== stat.size) throw new Error("Installed kit scaffold changed while being inspected.");
      content = fs.readFileSync(fd);
    } finally { fs.closeSync(fd); }
    // Fixtures may use a package-name import instead of the installer's absolute
    // binding. Bind only kit runtime imports; never copy application dependencies.
    if (/\.mjs$/.test(relative)) content = Buffer.from(content.toString("utf8").replace(/(["'])@hunpeolabs\/ai-agent-kit\/dist\/src\/([a-z-]+\.mjs)\1/g, (_, _quote, module) => JSON.stringify(new URL(module, import.meta.url).href)));
    bytes += content.length;
    files.push({ relative, content, mode: stat.mode & 0o777 });
  }
  // Inspect only the known installed inventory. User-owned sibling skills,
  // caches and symlinks are neither traversed nor copied into another task.
  for (const relative of [...allowed].sort()) {
    if (!SCAFFOLD_FILES.includes(relative) && !SCAFFOLD_DIRECTORIES.some(directory => relative.startsWith(`${directory}/`))) continue;
    if (relative.split("/").some(part => SKIP_PARTS.has(part) || part === ".env" || part.startsWith(".env."))) continue;
    if (fs.existsSync(path.join(root, relative)) || isLink(path.join(root, relative))) add(relative);
  }
  const metadata = path.join(root, ".ai-agent-kit", "installation.json");
  noSymlinksWithin(root, metadata);
  if (fs.existsSync(metadata)) {
    const stat = fs.lstatSync(metadata);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) throw new Error("Installed kit metadata is not a bounded regular file.");
    const content = fs.readFileSync(metadata);
    const value = JSON.parse(content);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Installed kit metadata is invalid.");
    files.push({ relative: ".ai-agent-kit/installation.json", content, mode: 0o600, metadata: true });
  }
  return files;
}

function isLink(file) { try { return fs.lstatSync(file).isSymbolicLink(); } catch (error) { if (error.code === "ENOENT") return false; throw error; } }
function workspaceStates(events) { return [...new Map(events.filter(event => event.type === "chat.workspace").map(event => [`${event.workspace.origin_root}:${event.workspace.task_id}:${event.workspace.session_key}`, event.workspace])).values()]; }
function markerFile(common, workspace) {
  const directory = path.join(common, "ai-agent-kit", "chat-workspaces");
  noSymlinksWithin(common, directory);
  return path.join(directory, `${deliveryDigest({ origin_root: workspace.origin_root, task_id: workspace.task_id, session_key: workspace.session_key })}.json`);
}
function markerIdentity(workspace) { const { origin_root, execution_root, branch, base_ref, base_commit, task_id, session_key, common_git_dir } = workspace; return { origin_root, execution_root, branch, base_ref, base_commit, task_id, session_key, common_git_dir }; }
function readMarker(file) {
  if (!fs.existsSync(file) && !isLink(file)) return null;
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 16_384) throw new Error("Unsafe chat workspace ownership marker.");
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function copyScaffoldFiles(files, executionRoot) {
  const warnings = [];
  for (const file of files) {
    const destination = path.join(executionRoot, file.relative);
    let content = file.content;
    if (file.metadata) {
      const metadata = JSON.parse(content);
      if (metadata.repositoryRoot != null) metadata.repositoryRoot = executionRoot;
      content = Buffer.from(`${JSON.stringify(metadata, null, 2)}\n`);
    }
    noSymlinksWithin(executionRoot, destination);
    if (fs.existsSync(destination)) {
      if (!fs.lstatSync(destination).isFile()) throw new Error("Chat scaffold destination is not a regular file.");
      if (!fs.readFileSync(destination).equals(content)) warnings.push(`Preserved existing scaffold: ${file.relative.replaceAll("\\", "/")}`);
      continue;
    }
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, content, { flag: "wx", mode: file.mode });
  }
  return warnings;
}

// Only use for an already owned, isolated task/preview worktree. Application
// files, credentials, approvals, dependency trees and runtime histories are absent.
export function copyChatWorkspaceScaffold({ originRoot, executionRoot }) {
  const origin = repository(originRoot), execution = repository(executionRoot);
  if (sameFilesystemPath(origin.root, execution.root) || !sameFilesystemPath(origin.common, execution.common)) throw new Error("Scaffold copies require a separate worktree of the same repository.");
  return { scaffold_warnings: copyScaffoldFiles(scaffoldSnapshot(origin.root), execution.root) };
}

// Only restore checkout EOL conversion during owned isolation setup or preview
// verification. Registered writable task workspaces never call this on resume.
// The operator's exact pinned bytes remain authoritative; behavior changes,
// missing inputs, credentials and local approvals are never copied or repaired.
export function restorePinnedVerificationEol({ originRoot, executionRoot }) {
  const origin = repository(originRoot), execution = repository(executionRoot);
  if (sameFilesystemPath(origin.root, execution.root) || !sameFilesystemPath(origin.common, execution.common)) throw new Error("Protected-input EOL restoration requires a separate worktree of the same repository.");
  const pinned = controlEvents(origin.root, "verification.policy").at(-1);
  if (!pinned) return { status: "NOT_PINNED", restored_paths: [] };
  if (deliveryDigest(readDeliveryJson(origin.root, pinned.source)) !== deliveryDigest(pinned.policy)) throw new Error("Protected verification policy source differs from its trusted pin.");
  const entries = Object.entries(pinned.protected_sources ?? {});
  if (entries.length > 10000) throw new Error("Protected verification EOL inputs exceed the file budget.");
  const repairs = []; let bytes = 0;
  const text = value => !value.includes(0) && Buffer.from(value.toString("utf8")).equals(value);
  const normalize = value => value.toString("utf8").replaceAll("\r\n", "\n");
  for (const [relative, expected] of entries) {
    if (expected == null) continue;
    if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error("Protected verification input has no trusted source hash.");
    if (relative.split("/").some(part => SKIP_PARTS.has(part) || part === ".env" || part.startsWith(".env.")) || /(?:^|\/)auth\.json$/i.test(relative)) continue;
    const destination = readDeliveryFile(execution.root, relative, 16 * 1024 * 1024);
    if (destination.sha256 === expected) continue;
    const source = readDeliveryFile(origin.root, relative, 16 * 1024 * 1024);
    if (source.sha256 !== expected) throw new Error(`Protected verification source changed: ${relative}`);
    if (!text(source.bytes) || !text(destination.bytes) || normalize(source.bytes) !== normalize(destination.bytes)) throw new Error(`Protected verification destination behavior differs from its trusted source: ${relative}`);
    bytes += source.bytes.length;
    if (bytes > 64 * 1024 * 1024) throw new Error("Protected verification EOL repairs exceed the byte budget.");
    repairs.push({ relative, bytes: source.bytes, before: destination.sha256 });
  }
  for (const repair of repairs) {
    const file = deliveryFile(execution.root, repair.relative);
    const directory = path.join(execution.root, ".ai-agent-kit", "eol-restore");
    noSymlinksWithin(execution.root, directory);
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    noSymlinksWithin(execution.root, directory);
    const temporary = path.join(directory, `${crypto.randomUUID()}.tmp`);
    const current = () => {
      const fd = fs.openSync(deliveryFile(execution.root, repair.relative), fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
      try {
        const stat = fs.fstatSync(fd), named = fs.lstatSync(file);
        if (!stat.isFile() || stat.nlink !== 1 || named.isSymbolicLink() || named.dev !== stat.dev || named.ino !== stat.ino || stat.size > 16 * 1024 * 1024 || crypto.createHash("sha256").update(fs.readFileSync(fd)).digest("hex") !== repair.before) throw new Error("Protected verification destination changed during EOL restoration.");
        return stat;
      } finally { fs.closeSync(fd); }
    };
    const original = current();
    try {
      fs.writeFileSync(temporary, repair.bytes, { flag: "wx", mode: 0o600 });
      const fd = fs.openSync(temporary, fs.constants.O_RDWR | (fs.constants.O_NOFOLLOW ?? 0));
      try {
        const stat = fs.fstatSync(fd), named = fs.lstatSync(temporary);
        if (!stat.isFile() || stat.nlink !== 1 || named.isSymbolicLink() || named.dev !== stat.dev || named.ino !== stat.ino || stat.size !== repair.bytes.length || !fs.readFileSync(fd).equals(repair.bytes)) throw new Error("Protected verification EOL temporary changed before replacement.");
        fs.fchmodSync(fd, original.mode & 0o777); fs.fsyncSync(fd);
      } finally { fs.closeSync(fd); }
      for (let attempt = 0; ; attempt++) {
        const observed = current();
        if (observed.dev !== original.dev || observed.ino !== original.ino || observed.mode !== original.mode) throw new Error("Protected verification destination identity changed during EOL restoration.");
        try { fs.renameSync(temporary, file); break; }
        catch (error) {
          if (process.platform !== "win32" || !["EPERM", "EACCES", "EBUSY"].includes(error.code) || attempt >= 20) throw error;
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
        }
      }
    } finally { try { fs.unlinkSync(temporary); } catch (error) { if (error.code !== "ENOENT") throw error; } }
  }
  return { status: "RESTORED", restored_paths: repairs.map(repair => repair.relative) };
}

function validateWorkspace(target, workspace) {
  if (!workspace || workspace.schema_version !== 1 || !/^[a-f0-9]{64}$/.test(workspace.session_key ?? "") || !/^[a-f0-9]{40,64}$/.test(workspace.base_commit ?? "")) throw new Error("Invalid chat workspace binding.");
  deliveryId(workspace.task_id);
  const source = repository(workspace.origin_root);
  const targetRepository = repository(target);
  if (!sameFilesystemPath(source.common, targetRepository.common) || !sameFilesystemPath(source.common, workspace.common_git_dir)) throw new Error("Chat workspace belongs to a different repository.");
  const expected = path.join(source.root, ".ai-agent-kit", "worktrees", `${workspace.task_id}-${workspace.session_key.slice(0, 12)}`);
  if (!sameFilesystemPath(expected, workspace.execution_root) || workspace.branch !== `hunpeolabs/chat-${workspace.task_id}-${workspace.session_key.slice(0, 12)}`) throw new Error("Chat workspace path or branch does not match its task owner.");
  noSymlinksWithin(source.root, expected);
  const child = repository(expected);
  if (!sameFilesystemPath(child.common, source.common) || git(expected, ["branch", "--show-current"]) !== workspace.branch) throw new Error("Chat workspace branch or Git identity changed.");
  if (git(expected, ["merge-base", "--is-ancestor", workspace.base_commit, "HEAD"], { optional: true }) === null) throw new Error("Chat workspace no longer contains its original base commit.");
  const listed = git(source.root, ["worktree", "list", "--porcelain"]);
  if (!listed.split(/\r?\n/).some(line => line.startsWith("worktree ") && sameFilesystemPath(line.slice(9), expected))) throw new Error("Chat workspace is no longer registered with Git.");
  const marker = readMarker(markerFile(source.common, workspace));
  if (!marker || deliveryDigest(marker) !== deliveryDigest(markerIdentity(workspace))) throw new Error("Chat workspace ownership marker does not match its task.");
  return { ...workspace, origin_root: source.root, execution_root: child.root };
}

export function inspectChatWorkspaces({ target }) { return workspaceStates(controlEvents(target, "chat.workspace")); }

export function validateChatWorkspace({ target, workspace }) {
  const result = validateWorkspace(target, workspace);
  const recorded = inspectChatWorkspaces({ target }).find(entry => entry.origin_root === result.origin_root && entry.task_id === result.task_id && entry.session_key === result.session_key);
  if (!recorded || deliveryDigest(markerIdentity(recorded)) !== deliveryDigest(markerIdentity(result))) throw new Error("Chat workspace has no matching host-controlled task binding.");
  return result;
}

// Some workflows bind model files, approvals or external tools to an exact
// checkout. Preserve those bindings until they support isolated execution.
// A conservative fallback keeps the existing workflow and writer guard intact.
export function inspectChatWorkspaceCompatibility({ target, routing, task, id }) {
  const root = fs.realpathSync(path.resolve(target));
  const reasons = [];
  if (["product_discovery", "mendix_migrate"].includes(routing?.workflow)) reasons.push(`ROOT_BOUND_WORKFLOW:${routing.workflow}`);
  if (task?.product_contract) reasons.push("BOUND_PRODUCT_CONTRACT");
  const taskId = id ?? task?.id;
  if (taskId != null) deliveryId(taskId);
  const boundState = [".ai-agent-kit/mendix/installation.json", ".ai-agent-kit/mendix-migrate/installation.json", ...(taskId ? [`.ai-agent-kit/product/${taskId}/flow.json`] : [])];
  for (const relative of boundState) {
    if (fs.existsSync(path.join(root, relative)) || isLink(path.join(root, relative))) reasons.push(`BOUND_STATE:${relative}`);
  }
  const aliases = [...new Set([path.resolve(target), root, ...(root.startsWith("/private/") ? [root.slice(8)] : [])])];
  for (const relative of [".mcp.json", ".codex/config.toml", ".claude/settings.json", ".cursor/mcp.json", ".vscode/mcp.json", ".gemini/settings.json", ".continue/config.json", ".ai/verification.json", ".ai/config/workflow-routing.json"]) {
    const file = path.join(root, relative);
    try {
      noSymlinksWithin(root, file);
      if (!fs.existsSync(file)) continue;
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.size > MAX_FILE_BYTES) { reasons.push(`UNINSPECTABLE_CONFIGURATION:${relative}`); continue; }
      const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
      let content;
      try { content = fs.readFileSync(fd, "utf8"); } finally { fs.closeSync(fd); }
      if (aliases.some(alias => content.includes(alias) || content.includes(alias.replaceAll("\\", "\\\\")))) reasons.push(`ABSOLUTE_ORIGIN_CONFIGURATION:${relative}`);
    } catch { reasons.push(`UNINSPECTABLE_CONFIGURATION:${relative}`); }
  }
  return { isolated: reasons.length === 0, reasons };
}

export function prepareChatWorkspace({ target, id, sessionKey }) {
  deliveryId(id);
  if (!/^[a-f0-9]{64}$/.test(sessionKey ?? "")) throw new Error("Chat workspace requires a valid host session key.");
  const source = repository(target);
  // Detect unborn repositories before creating any kit directory, branch or store.
  const baseCommit = git(source.root, ["rev-parse", "--verify", "HEAD^{commit}"], { optional: true });
  if (!baseCommit) throw new Error("Chat workspace requires an initial Git commit; preserve the current files and create the initial snapshot first.");
  const baseRef = git(source.root, ["branch", "--show-current"]) || baseCommit;
  const executionRoot = path.join(source.root, ".ai-agent-kit", "worktrees", `${id}-${sessionKey.slice(0, 12)}`);
  noSymlinksWithin(source.root, executionRoot);
  const candidate = { schema_version: 1, task_id: id, session_key: sessionKey, origin_root: source.root, execution_root: executionRoot, common_git_dir: source.common, branch: `hunpeolabs/chat-${id}-${sessionKey.slice(0, 12)}`, base_ref: baseRef, base_commit: baseCommit };
  return controlMutation(source.root, (events, append) => {
    const existing = workspaceStates(events).find(workspace => workspace.origin_root === source.root && workspace.task_id === id && workspace.session_key === sessionKey);
    if (existing) return validateWorkspace(source.root, existing);
    const anotherOwner = workspaceStates(events).find(workspace => workspace.origin_root === source.root && workspace.task_id === id && workspace.session_key !== sessionKey);
    if (anotherOwner) throw new Error("Chat task workspace belongs to another conversation.");
    const files = scaffoldSnapshot(source.root);
    const marker = markerFile(source.common, candidate);
    const owned = readMarker(marker);
    let workspace = candidate;
    if (owned) {
      if (owned.origin_root !== candidate.origin_root || owned.execution_root !== candidate.execution_root || owned.branch !== candidate.branch || owned.task_id !== id || owned.session_key !== sessionKey || owned.common_git_dir !== source.common) throw new Error("Chat workspace ownership collision.");
      workspace = { ...candidate, ...owned };
    } else {
      if (fs.existsSync(executionRoot) || isLink(executionRoot) || git(source.root, ["show-ref", "--verify", `refs/heads/${candidate.branch}`], { optional: true }) !== null) throw new Error("Chat workspace path or branch already exists without this task's ownership.");
      fs.mkdirSync(path.dirname(marker), { recursive: true, mode: 0o700 });
      fs.writeFileSync(marker, `${JSON.stringify(markerIdentity(candidate))}\n`, { flag: "wx", mode: 0o600 });
    }
    if (!fs.existsSync(executionRoot)) {
      fs.mkdirSync(path.dirname(executionRoot), { recursive: true, mode: 0o700 });
      const branchExists = git(source.root, ["show-ref", "--verify", `refs/heads/${workspace.branch}`], { optional: true }) !== null;
      git(source.root, ["worktree", "add", ...(branchExists ? [] : ["-b"]), ...(branchExists ? [executionRoot, workspace.branch] : [workspace.branch, executionRoot, workspace.base_commit])]);
    }
    validateWorkspace(source.root, workspace);
    const warnings = copyScaffoldFiles(files, executionRoot);
    restorePinnedVerificationEol({ originRoot: source.root, executionRoot });
    workspace = { ...workspace, dirty_origin: Boolean(git(source.root, ["status", "--porcelain=v1", "--untracked-files=all"])), scaffold_warnings: warnings, created_at: new Date().toISOString() };
    append("chat.workspace", { task_id: id, session_key: sessionKey, workspace });
    return workspace;
  });
}

function relocatePath(value, originRoot, executionRoot) {
  if (typeof value !== "string" || !path.isAbsolute(value)) return value;
  // Native macOS /var and /tmp aliases may differ from the canonical root.
  // Find that root alias before checking components inside the repository.
  let owner = path.resolve(value);
  while (!sameFilesystemPath(owner, originRoot)) {
    const parent = path.dirname(owner);
    if (parent === owner) throw new Error("Task routing or approval path is outside the chat origin repository.");
    owner = parent;
  }
  if (fs.lstatSync(owner).isSymbolicLink()) throw new Error("Task routing root cannot be a symbolic link.");
  const relative = path.relative(owner, value);
  noSymlinksWithin(owner, value);
  return path.resolve(executionRoot, relative);
}

export function relocateChatTask({ task, originRoot, executionRoot }) {
  if (!task || typeof task !== "object" || Array.isArray(task)) throw new Error("Chat task must be an object.");
  originRoot = fs.realpathSync(path.resolve(originRoot));
  executionRoot = fs.realpathSync(path.resolve(executionRoot));
  const result = structuredClone(task);
  if (result.workflow_routing) {
    for (const key of ["target", "workspace_root", "state_target"]) if (result.workflow_routing[key] != null) result.workflow_routing[key] = relocatePath(result.workflow_routing[key], originRoot, executionRoot);
    // Keep user-facing scope identity and requirements intact; only execution
    // filesystem locations move to the task's private worktree.
  }
  return result;
}
