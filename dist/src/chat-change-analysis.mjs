import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { sameFilesystemPath } from "./paths.mjs";

const MAX_FILES = 5000;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
const CONTRACT = /(^|\/)(?:package(?:-lock)?\.json|[^/]*lock(?:\.yaml|\.yml|\.json)?|[^/]*\.lock|[^/]*schema[^/]*|[^/]*migration[^/]*|[^/]*\.proto|[^/]*openapi[^/]*|[^/]*swagger[^/]*)(?:\/|$)|(^|\/)(?:api|contracts?|schemas?|migrations?)(?:\/|$)/i;
const CODE = /\.(?:[cm]?[jt]sx?|py|go|rs|java|cs|rb|php)$/i;
const digest = value => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
const safetyConfigs = new Map();

function gitEnvironment(extra = {}) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^GIT_/i.test(key)) delete env[key];
  return { ...env, GIT_OPTIONAL_LOCKS: "0", GIT_NO_REPLACE_OBJECTS: "1", ...extra };
}
function safeConfig(root) {
  if (safetyConfigs.has(root)) return safetyConfigs.get(root);
  const result = spawnSync("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "config", "--null", "--name-only", "--get-regexp", "^(merge\\..*\\.driver|filter\\..*\\.(clean|smudge|process|required))$"], { cwd: root, encoding: "utf8", timeout: 15000, maxBuffer: MAX_TOTAL_BYTES, env: gitEnvironment(), shell: false });
  if (result.error || ![0, 1].includes(result.status)) throw new Error("Cannot inspect safe Git merge/filter configuration");
  const args = result.stdout.split("\0").filter(Boolean).flatMap(key => ["-c", `${key}=${key.startsWith("merge.") ? "false" : key.endsWith(".required") ? "false" : ""}`]);
  safetyConfigs.set(root, args); return args;
}

function git(root, args, options = {}) {
  const result = spawnSync("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "diff.external=", ...safeConfig(root), ...args], {
    cwd: root, encoding: "utf8", timeout: 15000, maxBuffer: MAX_TOTAL_BYTES,
    ...options, env: gitEnvironment(options.env), shell: false
  });
  if (result.error || (!options.allowFailure && result.status !== 0)) throw new Error(`Git change inspection failed: ${result.error?.message ?? result.stderr?.toString().trim() ?? result.status}`.slice(0, 500));
  return result;
}
const output = (root, args, options) => git(root, args, options).stdout.trim();
function commit(root, value) {
  if (typeof value !== "string" || !value || value.startsWith("-") || /[\x00-\x20]/.test(value)) throw new Error("Invalid change base commit");
  return output(root, ["rev-parse", "--verify", `${value}^{commit}`]);
}
function branch(root, value) {
  if (typeof value !== "string" || !value || value.startsWith("-") || /[\x00-\x20]/.test(value)) throw new Error("Each chat requires a valid separate branch");
  if (output(root, ["check-ref-format", "--branch", value]) !== value) throw new Error("Invalid chat branch");
  return value;
}
function filePath(root, value) {
  if (!value || path.isAbsolute(value) || value.includes("\\") || /[\x00-\x1f\x7f]/.test(value) || value.split("/").some(part => !part || part === "." || part === ".." || part === ".git")) throw new Error("Unsafe candidate file path");
  let current = root;
  for (const part of value.split("/")) {
    current = path.join(current, part);
    try { if (fs.lstatSync(current).isSymbolicLink()) throw new Error("Symlink candidate paths are not inspected"); }
    catch (error) { if (error.code === "ENOENT") break; throw error; }
  }
  return path.join(root, value);
}
function rootInfo(input, target) {
  const requested = path.resolve(input.execution_root ?? target);
  if (/[\x00-\x1f\x7f]/.test(requested)) throw new Error("Unsafe execution root path");
  if (fs.lstatSync(requested).isSymbolicLink()) throw new Error("Symlink execution roots are not inspected");
  // JS realpath can preserve case/short-name aliases on Windows and other
  // case-insensitive filesystems. Bind to the actual directory identity, not
  // the spelling Git happens to return, and keep snapshot fingerprints stable.
  const root = fs.realpathSync.native(requested);
  if (!sameFilesystemPath(output(root, ["rev-parse", "--show-toplevel"]), root)) throw new Error("Chat execution root must be the repository/worktree root");
  const base = commit(root, input.base_commit ?? input.base_ref ?? "HEAD");
  const head = commit(root, "HEAD");
  if (git(root, ["merge-base", "--is-ancestor", base, head], { allowFailure: true }).status !== 0) throw new Error("Declared base is not an ancestor of the chat candidate");
  const actualBranch = output(root, ["branch", "--show-current"]);
  if (input.branch && input.branch !== actualBranch) throw new Error("Chat branch no longer matches its execution root; refresh ownership");
  return { root, base, head, branch: actualBranch, task_id: input.task_id ?? null, common: fs.realpathSync.native(output(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"])) };
}
function snapshot(info, temp) {
  const index = path.join(temp, crypto.randomUUID());
  const env = { GIT_INDEX_FILE: index };
  git(info.root, ["read-tree", info.head], { env });
  const paths = [...new Set([
    ...git(info.root, ["diff", "--no-ext-diff", "--name-only", "-z", info.base, info.head, "--"]).stdout.split("\0"),
    ...git(info.root, ["diff", "--no-ext-diff", "--name-only", "-z", info.head, "--"]).stdout.split("\0"),
    ...git(info.root, ["ls-files", "--others", "--exclude-standard", "-z"]).stdout.split("\0")
  ].filter(Boolean))].sort();
  if (paths.length > MAX_FILES) throw new Error(`Candidate exceeds ${MAX_FILES} dirty/untracked files`);
  const trustFileMode = output(info.root, ["config", "--bool", "--default", "true", "--get", "core.filemode"]) !== "false";
  const indexModes = new Map();
  if (!trustFileMode) for (const entry of git(info.root, ["ls-files", "--stage", "-z"]).stdout.split("\0").filter(Boolean)) {
    const separator = entry.indexOf("\t"), [mode, , stage] = entry.slice(0, separator).split(" ");
    if (stage === "0") indexModes.set(entry.slice(separator + 1), mode);
  }
  let bytes = 0; const files = []; const entries = [];
  for (const name of paths) {
    const absolute = filePath(info.root, name);
    if (!fs.existsSync(absolute)) { entries.push({ name, mode: "0" }); continue; }
    const stat = fs.statSync(absolute);
    if (!stat.isFile()) throw new Error("Submodules and non-file candidate paths need separate coordination");
    if (stat.size > MAX_FILE_BYTES || (bytes += stat.size) > MAX_TOTAL_BYTES) throw new Error("Candidate content exceeds the bounded analysis budget");
    const mode = trustFileMode ? stat.mode & 0o111 ? "100755" : "100644" : indexModes.get(name) ?? "100644";
    files.push({ absolute, name }); entries.push({ name, mode });
  }
  const rawBlobs = files.length ? output(info.root, ["hash-object", "-w", "--no-filters", "--stdin-paths"], { input: files.map(file => file.absolute).join("\n") + "\n" }).split(/\r?\n/) : [];
  const apply = blobs => {
    let blobIndex = 0;
    if (entries.length) git(info.root, ["update-index", "-z", "--index-info"], { env, input: entries.map(entry => `${entry.mode} ${entry.mode === "0" ? "0".repeat(info.head.length) : blobs[blobIndex++]}\t${entry.name}\0`).join("") });
  };
  apply(rawBlobs);
  const tree = output(info.root, ["write-tree"], { env });
  // Compare Git's repository representation, including its built-in text/EOL
  // conversion. safeConfig disables every external filter and merge driver.
  // Keep the exact raw tree independently, so even Git-clean EOL drift in a
  // task's committed files invalidates stale analysis without modifying WIP.
  const comparisonBlobs = files.length ? output(info.root, ["hash-object", "-w", "--stdin-paths"], { input: files.map(file => JSON.stringify(file.name)).join("\n") + "\n" }).split(/\r?\n/) : [];
  apply(comparisonBlobs);
  const comparisonTree = output(info.root, ["write-tree"], { env });
  const synthetic = output(info.root, ["commit-tree", comparisonTree, "-p", info.head], {
    input: "AI Agent Kit immutable chat comparison snapshot\n",
    env: { GIT_AUTHOR_NAME: "AI Agent Kit", GIT_AUTHOR_EMAIL: "snapshot@invalid.local", GIT_COMMITTER_NAME: "AI Agent Kit", GIT_COMMITTER_EMAIL: "snapshot@invalid.local", GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z" }
  });
  const currentHead = commit(info.root, "HEAD");
  if (currentHead !== info.head) throw new Error("Candidate HEAD changed during analysis; retry with the current source");
  return { tree, comparison_tree: comparisonTree, synthetic, head: info.head, base_commit: info.base, execution_root: info.root, branch: info.branch, task_id: info.task_id, fingerprint: digest({ root: info.root, base: info.base, head: info.head, tree, comparison_tree: comparisonTree, branch: info.branch }) };
}
function readBlobs(root, hashes) {
  const unique = [...new Set(hashes.filter(hash => !/^0+$/.test(hash)))]; const blobs = new Map();
  if (!unique.length) return blobs;
  const bytes = git(root, ["cat-file", "--batch"], { input: unique.join("\n") + "\n", encoding: null }).stdout;
  let offset = 0;
  for (const hash of unique) {
    const end = bytes.indexOf(10, offset); const header = bytes.subarray(offset, end).toString("utf8").split(" ");
    const size = Number(header[2]);
    if (end < 0 || header[0] !== hash || header[1] !== "blob" || !Number.isSafeInteger(size) || size < 0 || size > MAX_FILE_BYTES) throw new Error("Changed blob exceeds the bounded analysis budget or is unsupported");
    const content = bytes.subarray(end + 1, end + 1 + size); offset = end + size + 2;
    if (content.length !== size) throw new Error("Git blob inspection was truncated");
    blobs.set(hash, { binary: content.includes(0), source: content.includes(0) ? "" : content.toString("utf8") });
  }
  return blobs;
}
function symbols(source) {
  const lines = source.split("\n"); const result = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const match = line.match(/^\s*(?:(?:export|default|public|private|protected|static|async|pub)\s+)*(?:function\s*\*?\s+|(?:async\s+)?def\s+|fn\s+|func\s+(?:\([^)]*\)\s*)?)([A-Za-z_$][\w$]*)\s*\(/)
      ?? line.match(/^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\s*)?\([^)]*\)\s*(?::[^=]+)?=>/);
    if (match) result.push({ name: match[1], line: index + 1, signature: line.trim().split(/\{|=>/)[0].trim(), end: lines.length });
  }
  for (let index = 0; index < result.length - 1; index++) result[index].end = result[index + 1].line - 1;
  return result;
}
function changedFiles(info, snap) {
  const raw = git(info.root, ["diff", "--no-ext-diff", "--no-renames", "--raw", "--no-abbrev", "-z", info.base, snap.comparison_tree, "--"]).stdout.split("\0").filter(Boolean);
  if (raw.length / 2 > MAX_FILES) throw new Error(`Candidate exceeds ${MAX_FILES} changed files`);
  const rows = [];
  for (let index = 0; index < raw.length; index += 2) {
    const [beforeMode, afterMode, beforeHash, afterHash, kind] = raw[index].slice(1).split(" ");
    if ([beforeMode, afterMode].some(mode => mode === "120000" || mode === "160000")) throw new Error("Symlink and submodule changes require separate coordination");
    const name = raw[index + 1]; filePath(info.root, name); rows.push({ kind, name, beforeHash, afterHash });
  }
  const blobs = readBlobs(info.root, rows.flatMap(row => [row.beforeHash, row.afterHash]));
  const patches = git(info.root, ["diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--unified=0", info.base, snap.comparison_tree, "--"]).stdout.split(/^diff --git .*\n/gm).slice(1);
  const result = [];
  let bytes = 0;
  for (let index = 0; index < rows.length; index++) {
    const { kind, name, beforeHash, afterHash } = rows[index];
    const before = blobs.get(beforeHash), after = blobs.get(afterHash);
    bytes += Buffer.byteLength(before?.source ?? "") + Buffer.byteLength(after?.source ?? "");
    if (bytes > MAX_TOTAL_BYTES) throw new Error("Changed content exceeds the bounded analysis budget");
    const patch = patches[index] ?? "";
    const hunks = [...patch.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)].map(match => ({ old_start: +match[1], old_count: +(match[2] ?? 1), new_start: +match[3], new_count: +(match[4] ?? 1) }));
    const oldSymbols = symbols(before?.source ?? ""), newSymbols = symbols(after?.source ?? "");
    const touched = [...new Set([...oldSymbols.filter(symbol => hunks.some(hunk => hunk.old_start <= symbol.end && hunk.old_start + Math.max(1, hunk.old_count) - 1 >= symbol.line)), ...newSymbols.filter(symbol => hunks.some(hunk => hunk.new_start <= symbol.end && hunk.new_start + Math.max(1, hunk.new_count) - 1 >= symbol.line))].map(symbol => symbol.name))];
    const signatureChanges = newSymbols.filter(symbol => oldSymbols.some(old => old.name === symbol.name && old.signature !== symbol.signature)).map(symbol => symbol.name);
    result.push({ path: name, change: kind, content_hash: afterHash, hunks, symbols: touched, signature_changes: signatureChanges, contract: CONTRACT.test(name), binary: Boolean(before?.binary || after?.binary), supported: kind === "M" && CODE.test(name) && !before?.binary && !after?.binary && touched.length > 0, source: after?.source ?? "" });
  }
  return result;
}
function dependencyRisks(left, right) {
  const risks = [];
  for (const [own, other, side] of [[left, right, "left"], [right, left, "right"]]) {
    for (const file of own) {
      if (file.contract) risks.push({ kind: "SHARED_CONTRACT", side, file: file.path, reason: "Contract, schema or dependency change requires combined validation" });
      for (const symbol of file.signature_changes) risks.push({ kind: "SIGNATURE_CHANGE", side, file: file.path, symbol });
      for (const peer of other) {
        if (peer.path === file.path) continue;
        for (const symbol of file.symbols) {
          if (new RegExp(`\\b${symbol.replace(/[$]/g, "\\$")}\\s*\\(`).test(peer.source)) risks.push({ kind: "SYMBOL_REFERENCE", side, file: file.path, symbol, referenced_by: peer.path, advisory: true });
        }
        const imports = [...peer.source.matchAll(/(?:\bfrom\s*|\brequire\s*\(|\bimport\s*\(?\s*)["'](\.[^"']+)["']/g)].map(match => path.posix.normalize(path.posix.join(path.posix.dirname(peer.path), match[1])));
        if (imports.some(value => [file.path, file.path.replace(/\.[^.]+$/, ""), file.path.replace(/\/index\.[^.]+$/, "")].includes(value))) risks.push({ kind: "IMPORT_REFERENCE", side, file: file.path, referenced_by: peer.path, advisory: true });
      }
    }
  }
  return risks;
}
function unavailable(error, evidence = {}) {
  return { schema_version: 1, status: "UNKNOWN", files: { left: [], right: [] }, overlaps: [], dependency_risks: [], merge: { status: "NOT_RUN", conflicts: [] }, next_action: "Refresh the candidate and retry analysis; continue isolated work without assuming semantic independence.", human_required: false, evidence: { ...evidence, reason: error.message, semantic_independence_proven: false, requires_reanalysis_before_apply: true } };
}

/** Read-only with respect to worktrees, indexes and refs. Only immutable Git objects are written. */
export function analyzeChatChanges(options = {}) {
  let temp;
  try {
    safetyConfigs.clear();
    const target = path.resolve(options.target ?? process.cwd());
    if (!options.left || !options.right) throw new Error("Change analysis requires two chat candidates");
    const targetHead = commit(target, "HEAD");
    const left = rootInfo(options.left, target), right = rootInfo(options.right, target);
    if (!sameFilesystemPath(left.common, right.common)) throw new Error("Candidates must belong to the same Git repository; isolated clones need object exchange first");
    if (sameFilesystemPath(left.root, right.root)) throw new Error("Separate candidate worktrees are required to distinguish change ownership");
    temp = fs.mkdtempSync(path.join(os.tmpdir(), "aak-chat-analysis-"));
    const leftSnapshot = snapshot(left, temp), rightSnapshot = snapshot(right, temp);
    const leftFiles = changedFiles(left, leftSnapshot), rightFiles = changedFiles(right, rightSnapshot);
    // Installed bootstrap files may be copied into both new worktrees. Equal
    // additions are already compatible; retain them in the immutable snapshots
    // and report them, without inventing a peer conflict for every installed file.
    const identicalSharedAdditions = leftFiles.filter(file => file.change === "A" && rightFiles.some(peer => peer.change === "A" && peer.path === file.path && peer.content_hash === file.content_hash)).map(file => file.path);
    const shared = new Set(identicalSharedAdditions);
    const effectiveLeft = leftFiles.filter(file => !shared.has(file.path)), effectiveRight = rightFiles.filter(file => !shared.has(file.path));
    const overlaps = effectiveLeft.flatMap(file => effectiveRight.filter(peer => peer.path === file.path).map(peer => ({ file: file.path, symbols: file.symbols.filter(symbol => peer.symbols.includes(symbol)), same_file: true, advisory: true })));
    const risks = dependencyRisks(effectiveLeft, effectiveRight);
    const result = git(target, ["merge-tree", "--write-tree", "--name-only", "-z", leftSnapshot.synthetic, rightSnapshot.synthetic], { allowFailure: true });
    const parts = result.stdout.split("\0");
    const mergedTree = parts[0]?.trim();
    if (![0, 1].includes(result.status) || !/^[a-f0-9]{40,64}$/.test(mergedTree ?? "")) throw new Error("Git merge-tree could not verify the combined candidate");
    const conflicts = result.status === 1 ? parts.slice(1, parts.indexOf("", 1) === -1 ? undefined : parts.indexOf("", 1)).filter(Boolean) : [];
    // Re-snapshot, including dirty and untracked files: stale analysis never authorizes a later candidate.
    const leftCurrent = snapshot(left, temp), rightCurrent = snapshot(right, temp);
    if (leftSnapshot.fingerprint !== leftCurrent.fingerprint || rightSnapshot.fingerprint !== rightCurrent.fingerprint || commit(target, "HEAD") !== targetHead) throw new Error("Candidate content or integration target changed during analysis; retry with the current source");
    const unsupported = [...effectiveLeft, ...effectiveRight].filter(file => !file.supported && !file.contract).map(file => ({ file: file.path, change: file.change, binary: file.binary }));
    const status = result.status === 1 ? "CONFLICT" : risks.length || overlaps.some(overlap => overlap.symbols.length) ? "SYNC_REQUIRED" : unsupported.length ? "UNKNOWN" : "INDEPENDENT";
    const publicFiles = files => files.map(({ source, ...file }) => file);
    const evidence = { left: leftSnapshot, right: rightSnapshot, target_head: targetHead, candidate_fingerprint: digest({ left: leftSnapshot.fingerprint, right: rightSnapshot.fingerprint, target_head: targetHead }), common_git_dir: left.common, identical_shared_additions: identicalSharedAdditions, unsupported, semantic_independence_proven: false, symbol_analysis: "advisory declaration and reference scan; no complete call graph", requires_combined_validation: true, requires_reanalysis_before_apply: true, immutable_objects_written: true, refs_mutated: false, user_index_mutated: false, worktrees_mutated: false };
    return { schema_version: 1, status, files: { left: publicFiles(leftFiles), right: publicFiles(rightFiles) }, overlaps, dependency_risks: risks, merge: { status: result.status === 0 ? "CLEAN" : "CONFLICT", tree: mergedTree, conflicts }, next_action: status === "INDEPENDENT" ? "Continue separate tasks and validate each task plus the combined candidate before delivery." : status === "CONFLICT" ? "Automatically reconcile the overlapping patch in an isolated candidate, then reanalyze and validate; ask only if requirements remain irreconcilable." : status === "SYNC_REQUIRED" ? "Synchronize contracts or task order, reanalyze, and validate both task behavior and the combined candidate." : "Continue isolated tasks, inspect unsupported surfaces, and obtain combined validation before treating changes as compatible.", human_required: false, evidence };
  } catch (error) { return unavailable(error); }
  finally { if (temp) fs.rmSync(temp, { recursive: true, force: true }); }
}

/** A delivery plan only: no branch updates, remote writes, commits or MR creation. */
export function planChatMergeRequests(options = {}) {
  const target = path.resolve(options.target ?? process.cwd());
  if (!options.left || !options.right) throw new Error("MR planning requires two chat candidates");
  const left = options.left, right = options.right;
  const leftBranch = branch(target, left.branch), rightBranch = branch(target, right.branch);
  if (leftBranch === rightBranch || (left.task_id && left.task_id === right.task_id)) throw new Error("Two tasks require two distinct delivery branches and task identities");
  const analysis = analyzeChatChanges(options);
  const suppliedFingerprint = options.analysis?.evidence?.candidate_fingerprint;
  const stale = Boolean(suppliedFingerprint && suppliedFingerprint !== analysis.evidence?.candidate_fingerprint);
  const baseRef = options.base_ref ?? left.base_ref ?? right.base_ref ?? (output(target, ["branch", "--show-current"]) || left.base_commit || "HEAD");
  const baseCommit = commit(target, baseRef);
  const baseIsCommit = /^[a-f0-9]{40,64}$/.test(baseRef) || baseRef === "HEAD";
  if (!baseIsCommit) branch(target, baseRef);
  const stacked = analysis.status !== "INDEPENDENT";
  const requests = [
    { task_id: left.task_id ?? "left", branch: leftBranch, base_ref: baseRef, diff_base: baseRef, depends_on: [], own_changes_only: true, own_changes_verified: false, preparation_required: ["Commit only this task's owned changes and verify its review diff and checks.", ...(baseIsCommit ? ["Resolve the destination branch before creating the remote MR; this local plan currently identifies the destination by commit."] : [])] },
    { task_id: right.task_id ?? "right", branch: rightBranch, base_ref: stacked ? leftBranch : baseRef, diff_base: stacked ? leftBranch : baseRef, depends_on: stacked ? [left.task_id ?? "left"] : [], own_changes_only: true, own_changes_verified: false, synchronize_base_before_delivery: stacked, preparation_required: stacked ? ["Replay only this task's owned commits onto the first task's current verified branch in an isolated candidate.", "Verify that the stacked diff contains only this task's change and run task plus combined checks before creating its MR."] : ["Commit only this task's owned changes and verify its review diff and checks.", ...(baseIsCommit ? ["Resolve the destination branch before creating the remote MR."] : [])] }
  ];
  return { schema_version: 1, status: "PLANNED", mode: stacked ? "STACKED" : "INDEPENDENT", merge_requests: requests, base_commit: baseCommit, destination_branch_required: baseIsCommit, prepared: false, ready_for_delivery: false, analysis_status: analysis.status, candidate_fingerprint: analysis.evidence?.candidate_fingerprint ?? null, supplied_analysis_stale: stale, integration_required: true, verification_required: true, remote_mutated: false, human_required: false, after_parent_merge: stacked ? { task_id: right.task_id ?? "right", base_ref: baseRef, action: "Replay only the dependent task commits onto the merged target, retarget its MR, inspect its diff and reverify. Do not merge the child MR into the parent branch." } : null };
}
