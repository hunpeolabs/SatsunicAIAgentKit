import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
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

function git(root, args, { optional = false, env: extraEnv = {}, input, maxBuffer = 8 * 1024 * 1024 } = {}) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^GIT_/i.test(key)) delete env[key];
  Object.assign(env, extraEnv);
  const result = spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", ...args], { cwd: root, env, input, encoding: "utf8", timeout: 120_000, maxBuffer });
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

// Restoring LF after a CRLF checkout can leave Git's cached size reporting a
// modification even when the canonical blob is unchanged. Invalidate only those
// cached stats, retaining every existing staged blob, mode and visible flag.
// A private alternate index behind Git's real lock prevents lost staged work;
// no command reads source content through a project filter or stages new bytes.
function refreshProtectedIndexStats(execution, paths) {
  if (!paths.length) return;
  const filterKeys = git(execution.root, ["config", "--null", "--name-only", "--list"]).split("\0").filter(key => /^filter\..*\.(clean|smudge|process|required)$/i.test(key));
  const safeFilters = filterKeys.flatMap(key => ["-c", `${key}=${key.endsWith(".required") ? "false" : ""}`]);
  const requestedIndex = path.resolve(execution.root, git(execution.root, [...safeFilters, "rev-parse", "--git-path", "index"]));
  let commonAlias = path.dirname(requestedIndex);
  while (!sameFilesystemPath(commonAlias, execution.common)) {
    const parent = path.dirname(commonAlias);
    if (parent === commonAlias) throw new Error("Protected verification Git index is outside its owning repository.");
    commonAlias = parent;
  }
  if (fs.lstatSync(commonAlias).isSymbolicLink()) throw new Error("Unsafe protected verification Git index directory.");
  noSymlinksWithin(commonAlias, requestedIndex);
  const index = path.join(execution.common, path.relative(commonAlias, requestedIndex));
  noSymlinksWithin(execution.common, index);
  const readIndex = () => {
    noSymlinksWithin(execution.common, index);
    const fd = fs.openSync(index, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    try {
      const stat = fs.fstatSync(fd), named = fs.lstatSync(index);
      if (!stat.isFile() || stat.nlink !== 1 || named.isSymbolicLink() || named.dev !== stat.dev || named.ino !== stat.ino || stat.size > 64 * 1024 * 1024) throw new Error("Unsafe protected verification Git index.");
      return { stat, bytes: fs.readFileSync(fd) };
    } finally { fs.closeSync(fd); }
  };
  const lock = `${index}.lock`;
  let owned, failure;
  try {
    const fd = fs.openSync(lock, "wx", 0o600);
    owned = fs.fstatSync(fd);
    let original;
    try { original = readIndex(); fs.writeFileSync(fd, original.bytes); fs.fchmodSync(fd, original.stat.mode & 0o777); }
    finally { fs.closeSync(fd); }
    const options = { env: { GIT_INDEX_FILE: lock }, maxBuffer: 64 * 1024 * 1024 };
    const entries = () => git(execution.root, [...safeFilters, "ls-files", "--stage", "-v", "-z"], options);
    const staged = () => git(execution.root, [...safeFilters, "diff", "--cached", "--raw", "--no-ext-diff", "--no-textconv", "--no-renames", "--no-abbrev", "-z", "HEAD", "--"], options);
    const before = entries(), stagedBefore = staged(), requested = new Set(paths);
    const retained = before.split("\0").flatMap(entry => {
      const match = /^H (100644|100755) ([a-f0-9]{40,64}) 0\t([\s\S]+)$/.exec(entry);
      return match && requested.has(match[3]) ? [`${match[1]} ${match[2]}\t${match[3]}\0`] : [];
    });
    if (!retained.length) return;
    git(execution.root, [...safeFilters, "update-index", "-z", "--index-info"], { ...options, input: retained.join("") });
    const stat = fs.lstatSync(lock);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 64 * 1024 * 1024) throw new Error("Unsafe protected verification Git index lock.");
    owned = stat;
    if (entries() !== before || staged() !== stagedBefore) throw new Error("Protected verification index refresh changed staged work or index flags.");
    const publishable = fs.openSync(lock, fs.constants.O_RDWR | (fs.constants.O_NOFOLLOW ?? 0));
    try {
      const current = fs.fstatSync(publishable);
      if (current.dev !== owned.dev || current.ino !== owned.ino || current.nlink !== 1 || !current.isFile()) throw new Error("Protected verification index lock changed before publication.");
      fs.fchmodSync(publishable, original.stat.mode & 0o777);
      fs.fsyncSync(publishable);
    } finally { fs.closeSync(publishable); }
    for (let attempt = 0; ; attempt++) {
      const current = readIndex(), named = fs.lstatSync(lock);
      if (current.stat.dev !== original.stat.dev || current.stat.ino !== original.stat.ino || current.stat.mode !== original.stat.mode || !current.bytes.equals(original.bytes) || named.dev !== owned.dev || named.ino !== owned.ino || named.isSymbolicLink() || named.nlink !== 1) throw new Error("Protected verification index changed during stat refresh.");
      try { fs.renameSync(lock, index); owned = null; break; }
      catch (error) {
        if (process.platform !== "win32" || !["EPERM", "EACCES", "EBUSY"].includes(error.code) || attempt >= 20) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
      }
    }
  } catch (error) { failure = error; throw error; }
  finally {
    if (owned) {
      try {
        const named = fs.lstatSync(lock);
        if (named.dev === owned.dev && named.ino === owned.ino && named.isFile() && named.nlink === 1) fs.unlinkSync(lock);
      } catch (error) {
        if (error.code !== "ENOENT") throw failure ? new AggregateError([failure, error], "Protected verification index refresh failed and its owned lock could not be removed.") : error;
      }
    }
  }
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
  const repairs = [], verifiedPaths = []; let bytes = 0;
  const text = value => !value.includes(0) && Buffer.from(value.toString("utf8")).equals(value);
  const normalize = value => value.toString("utf8").replaceAll("\r\n", "\n");
  for (const [relative, expected] of entries) {
    if (expected == null) continue;
    if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error("Protected verification input has no trusted source hash.");
    if (relative.split("/").some(part => SKIP_PARTS.has(part) || part === ".env" || part.startsWith(".env.")) || /(?:^|\/)auth\.json$/i.test(relative)) continue;
    const destination = readDeliveryFile(execution.root, relative, 16 * 1024 * 1024);
    verifiedPaths.push(relative);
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
  refreshProtectedIndexStats(execution, verifiedPaths);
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
function literalOriginReference(content, aliases) {
  for (const alias of aliases.flatMap(value => [value, value.replaceAll("\\", "\\\\")])) {
    let index = -1;
    while ((index = content.indexOf(alias, index + 1)) !== -1) {
      const before = content[index - 1], after = content[index + alias.length];
      if ((!before || /[\s"'=([{,:]/.test(before)) && (!after || /[\\/\s"',;?)\]}]/.test(after))) return true;
    }
  }
  return false;
}
function configurationJson(content, trailingCommas) {
  // The selected native config formats allow comments; VS Code and Continue
  // also allow trailing commas. Preserve quoted strings and URLs exactly.
  const parts = []; let start = 0;
  for (let index = 0; index < content.length; index++) {
    if (content[index] === '"') {
      for (index++; index < content.length; index++) {
        if (content[index] === "\\") index++;
        else if (content[index] === '"') break;
      }
      continue;
    }
    if (content[index] !== "/" || !["/", "*"].includes(content[index + 1])) continue;
    parts.push(content.slice(start, index), " ");
    if (content[index + 1] === "/") { while (index < content.length && !/[\r\n]/.test(content[index])) index++; }
    else {
      const end = content.indexOf("*/", index + 2);
      if (end < 0) throw new Error("Unterminated VS Code configuration comment.");
      index = end + 2;
    }
    start = index; index--;
  }
  parts.push(content.slice(start));
  content = parts.join(""); start = 0; parts.length = 0;
  if (!trailingCommas) return content;
  for (let index = 0; index < content.length; index++) {
    if (content[index] === '"') {
      for (index++; index < content.length; index++) {
        if (content[index] === "\\") index++;
        else if (content[index] === '"') break;
      }
    } else if (content[index] === ",") {
      let next = index + 1, before = index - 1;
      while (/\s/.test(content[next] ?? "")) next++;
      while (/\s/.test(content[before] ?? "")) before--;
      if (before >= 0 && !["{", "[", ",", ":"].includes(content[before]) && ["}", "]"].includes(content[next])) { parts.push(content.slice(start, index)); start = index + 1; }
    }
  }
  parts.push(content.slice(start)); return parts.join("");
}
function configurationStrings(content, relative) {
  if (relative.endsWith(".toml")) {
    const values = [];
    // Inspect quoted strings only, without interpreting TOML tables or values.
    // Both multiline instruction text and Windows basic-string escapes occur
    // in ordinary Codex configuration.
    for (let index = 0; index < content.length; index++) {
      if (content[index] === "#") { while (index < content.length && content[index] !== "\n") index++; continue; }
      const quote = content[index];
      if (!["'", '"'].includes(quote)) continue;
      const width = content.startsWith(quote.repeat(3), index) ? 3 : 1, start = index + width;
      let end = start, suffix = "", closed = false;
      for (; end < content.length; end++) {
        if (quote === '"' && content[end] === "\\") { end++; continue; }
        if (width === 1 && /[\r\n]/.test(content[end])) throw new Error("Unsupported unterminated configuration string.");
        if (!content.startsWith(quote.repeat(width), end)) continue;
        let count = width;
        if (width === 3) {
          while (content[end + count] === quote) count++;
          if (count > 5) throw new Error("Unsupported configuration quotation.");
          suffix = quote.repeat(count - width);
        }
        index = end + count - 1; closed = true; break;
      }
      if (!closed) throw new Error("Unsupported unterminated configuration string.");
      if (values.length >= 20000) throw new Error("Configuration reference inspection exceeds its string budget.");
      let value = content.slice(start, end) + suffix;
      if (width === 3) value = value.replace(/^\r?\n/, "");
      if (quote === '"') {
        let decoded = "";
        const escapes = { b: "\b", t: "\t", n: "\n", f: "\f", r: "\r", '"': '"', "\\": "\\" };
        for (let offset = 0; offset < value.length; offset++) {
          if (value[offset] !== "\\") { decoded += value[offset]; continue; }
          const escape = value[++offset];
          if (width === 3 && /[\r\n]/.test(escape ?? "")) { while (/\s/.test(value[offset + 1] ?? "")) offset++; continue; }
          if (Object.hasOwn(escapes, escape)) { decoded += escapes[escape]; continue; }
          const digits = escape === "u" ? 4 : escape === "U" ? 8 : 0, hex = value.slice(offset + 1, offset + digits + 1);
          const point = Number.parseInt(hex, 16);
          if (!digits || hex.length !== digits || !/^[a-f0-9]+$/i.test(hex) || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) throw new Error("Unsupported configuration string escape.");
          decoded += String.fromCodePoint(point); offset += digits;
        }
        value = decoded;
      }
      values.push(value);
    }
    return values;
  }
  const jsonc = [".vscode/mcp.json", ".continue/config.json"].includes(relative);
  const document = JSON.parse(jsonc || relative === ".gemini/settings.json" ? configurationJson(content, jsonc) : content);
  if (!document || typeof document !== "object" || Array.isArray(document)) throw new Error("Unsupported configuration document.");
  const values = [], pending = [{ value: document, depth: 0 }];
  let visited = 0;
  while (pending.length) {
    const { value, depth } = pending.pop();
    if (++visited > 20000 || depth > 64) throw new Error("Configuration reference inspection exceeds its structure budget.");
    if (typeof value === "string") values.push(value);
    else if (value && typeof value === "object") {
      const children = Object.entries(value).flat();
      if (visited + pending.length + children.length > 20000) throw new Error("Configuration reference inspection exceeds its structure budget.");
      for (const child of children) pending.push({ value: child, depth: depth + 1 });
    }
  }
  return values;
}
function configurationWords(value) {
  // This only keeps quoted path words together; it does not evaluate a shell.
  // Ambiguous quoting retains the original checkout through the caller's
  // conservative UNINSPECTABLE_CONFIGURATION result.
  const words = []; let word = "", quote = null, active = false;
  const append = () => {
    if (!active) return;
    if (words.length >= 20000) throw new Error("Configuration command inspection exceeds its token budget.");
    words.push(word); word = ""; active = false;
  };
  for (let index = 0; index < value.length; index++) {
    const character = value[index];
    if (character === "\\" && ["'", '"'].includes(value[index + 1])) throw new Error("Unsupported escaped configuration quotation.");
    if (quote) {
      if (character === quote) quote = null;
      else word += character;
    } else if (["'", '"'].includes(character) && (!active || word.endsWith("="))) { quote = character; active = true; }
    else if (/[\s;|&()<>]/.test(character)) append();
    else { word += character; active = true; }
    if (word.length > 32768) throw new Error("Configuration command inspection exceeds its word budget.");
  }
  if (quote) throw new Error("Unsupported unterminated configuration quotation.");
  append(); return words;
}
function filesystemOriginReference(value, root, inspection) {
  const flag = value.match(/^(?:--[A-Za-z0-9_.-]+|[A-Za-z_][A-Za-z0-9_]*|\$env:[A-Za-z_][A-Za-z0-9_]*)=(.*)$/is);
  value = flag ? flag[1] : value;
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
  if (/^file:/i.test(value)) {
    if (value.length > 32768) throw new Error("Configuration file URL exceeds its path budget.");
    const url = new URL(value);
    if (url.hostname && url.hostname !== "localhost") throw new Error("Unsupported remote configuration file URL.");
    value = fileURLToPath(url);
  }
  if (!path.isAbsolute(value)) return false;
  if (value.length > 32768 || /[\x00-\x1f\x7f]/.test(value) || /^(?:\\\\|\/\/)/.test(value)) throw new Error("Unsupported absolute configuration reference.");
  if (++inspection.references > 256) throw new Error("Configuration reference inspection exceeds its path budget.");
  let candidate = path.resolve(value);
  for (let depth = 0; depth < 64; depth++) {
    if (inspection.cache.has(candidate)) return inspection.cache.get(candidate);
    if (++inspection.steps > 4096) throw new Error("Configuration reference inspection exceeds its filesystem budget.");
    try {
      fs.lstatSync(candidate);
      if (sameFilesystemPath(candidate, root)) { inspection.cache.set(candidate, true); return true; }
    } catch (error) { if (!["ENOENT", "ENOTDIR"].includes(error.code)) throw error; }
    const parent = path.dirname(candidate);
    if (parent === candidate) { inspection.cache.set(candidate, false); return false; }
    candidate = parent;
  }
  throw new Error("Configuration reference inspection exceeds its path depth budget.");
}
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
  const aliases = [...new Set([path.resolve(target), root, fs.realpathSync.native(root), ...(root.startsWith("/private/") ? [root.slice(8)] : [])])];
  const inspection = { references: 0, steps: 0, cache: new Map() };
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
      if (literalOriginReference(content, aliases) || configurationStrings(content, relative).some(value => {
        if (filesystemOriginReference(value, root, inspection)) return true;
        // Retain embedded command references when their filesystem spelling
        // differs from this invocation's native alias (including Windows 8.3).
        if (!/(?:^|[\s"'=])(?:\/|[A-Za-z]:[\\/]|file:)/i.test(value)) return false;
        for (const word of configurationWords(value)) if (filesystemOriginReference(word, root, inspection)) return true;
        return false;
      })) reasons.push(`ABSOLUTE_ORIGIN_CONFIGURATION:${relative}`);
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
