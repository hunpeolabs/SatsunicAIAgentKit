import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { persistChatCoordinationReport } from "./chat-coordination-report.mjs";
import { sameFilesystemPath } from "./paths.mjs";

// This bridge handles bounded local task intake and coordination. It cannot launch coding/model workers, pin policy,
// approve edits, sign reviews, or grant a native tool permission.
const fields = new Set(["--id", "--goal", "--hint", "--acceptance", "--intent", "--correction", "--answer", "--format", "--subsystem"]);
export function parseHostWorkCommand(command) {
  if (typeof command !== "string" || command.length > 16384 || /[$`\\\r\n%!^]/.test(command)) return null;
  const tokens = []; let remaining = command.trim();
  while (remaining) {
    const match = remaining.match(/^(?:"([^"]*)"|'([^']*)'|([^\s"']+))(?:\s+|$)/);
    if (!match || (match[3] && /[;&|<>()]/.test(match[3]))) return null;
    tokens.push(match[1] ?? match[2] ?? match[3]); remaining = remaining.slice(match[0].length);
  }
  if (tokens[0] !== "node" || tokens[1] !== ".ai/scripts/kit.mjs" || !["work", "chats"].includes(tokens[2])) return null;
  const argv = tokens.slice(2);
  if (!validArgs(argv)) return null;
  return argv;
}
export function parseHostWorkInvocation({ event, originRoot, executionRoot }) {
  if (event.tool_name !== "Bash") return null;
  const input = event.tool_input ?? {};
  let command = input.command;
  let root = path.resolve(event.cwd ?? originRoot, input.workdir ?? input.cwd ?? ".");
  const cd = typeof command === "string" && command.match(/^cd (?:"([^"$`\\\r\n]+)"|'([^'\r\n]+)'|([^\s;&|$`\\]+)) && (.+)$/);
  if (cd) { root = path.resolve(root, cd[1] ?? cd[2] ?? cd[3]); command = cd[4]; }
  const argv = parseHostWorkCommand(command);
  if (!argv) return null;
  root = fs.realpathSync.native(root);
  if (![originRoot, executionRoot].filter(Boolean).some(value => sameFilesystemPath(value, root))) throw new Error("Internal chat command must run in its origin or owned task workspace.");
  return { argv, root };
}
function validArgs(argv) {
  if (Array.isArray(argv) && argv[0] === "chats") {
    if (argv[1] === "coordinate") return argv.length === 4 && argv[2] === "--id" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(argv[3] ?? "");
    if (argv[1] === "delivery") {
      if (![4, 6].includes(argv.length) || argv[2] !== "--id" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(argv[3] ?? "")) return false;
      return argv.length === 4 || argv[4] === "--base" && /^[A-Za-z0-9][A-Za-z0-9._/-]{0,240}$/.test(argv[5] ?? "") && !argv[5].includes("..");
    }
    if (!["status", "compare", "mrs", "sync"].includes(argv[1]) || argv.length % 2 !== 0 || argv.length > 6) return false;
    for (let i = 2; i < argv.length; i += 2) if (!["--left", "--right"].includes(argv[i]) || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(argv[i + 1] ?? "")) return false;
    return argv[1] === "status" ? argv.length === 2 : argv.length === 6 && new Set([argv[2], argv[4]]).size === 2;
  }
  if (!Array.isArray(argv) || argv[0] !== "work" || argv.length % 2 !== 1 || argv.length > 65) return false;
  for (let i = 1; i < argv.length; i += 2) if (!fields.has(argv[i]) || typeof argv[i + 1] !== "string" || !argv[i + 1] || argv[i + 1].length > 4096) return false;
  for (let i = 1; i < argv.length; i += 2) {
    if (argv[i] === "--subsystem" && (path.isAbsolute(argv[i + 1]) || /^[A-Za-z]:/.test(argv[i + 1]) || argv[i + 1].split(/[\\/]/).includes(".."))) return false;
  }
  const id = argv.indexOf("--id");
  return id >= 0 && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(argv[id + 1]);
}
function receiptLocation(root, sessionId, create = false) {
  root = fs.realpathSync.native(root);
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(sessionId ?? "")) throw new Error("Invalid host work session");
  const git = spawnSync("git", ["rev-parse", "--git-common-dir"], { cwd: root, encoding: "utf8", timeout: 5000 });
  if (git.status !== 0) throw new Error("Host work requires a Git repository");
  const common = path.resolve(root, git.stdout.trim());
  if (fs.lstatSync(common).isSymbolicLink()) throw new Error("Unsafe Git control directory");
  let directory = common;
  for (const part of ["ai-agent-kit", "chat-work"]) {
    directory = path.join(directory, part);
    if (fs.existsSync(directory)) {
      if (!fs.lstatSync(directory).isDirectory() || fs.lstatSync(directory).isSymbolicLink()) throw new Error("Unsafe host work receipt directory");
    } else if (create) {
      try { fs.mkdirSync(directory, { mode: 0o700 }); } catch (error) { if (error.code !== "EEXIST") throw error; }
      if (!fs.lstatSync(directory).isDirectory() || fs.lstatSync(directory).isSymbolicLink()) throw new Error("Unsafe host work receipt directory");
    }
  }
  const name = crypto.createHash("sha256").update(JSON.stringify({ root, sessionId })).digest("hex");
  return { root, file: path.join(directory, `${name}.json`) };
}
function atomicHostFile(file, content, deps = {}) {
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  let failed = false, primary;
  try {
    fs.writeFileSync(temporary, content, { flag: "wx", mode: 0o600 });
    const rename = deps.renameSync ?? fs.renameSync;
    const wait = deps.wait ?? (ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms));
    // A Windows reader can briefly deny replacing its open destination. Keep
    // the previous receipt/state intact, retry within one second, and never
    // fall back to deleting the destination or writing through an open file.
    for (let attempt = 0; ; attempt++) {
      try { rename(temporary, file); break; }
      catch (error) {
        if ((deps.platform ?? process.platform) !== "win32" || !["EPERM", "EACCES", "EBUSY"].includes(error.code) || attempt >= 20) throw error;
        wait(50);
      }
    }
  } catch (error) { failed = true; primary = error; throw error; }
  finally {
    try { fs.unlinkSync(temporary); }
    catch (error) {
      if (error.code !== "ENOENT") {
        if (failed) throw new AggregateError([primary, error], "Host work publication failed and its temporary file could not be removed", { cause: primary });
        throw error;
      }
    }
  }
}
export function saveHostWorkResult(root, sessionId, argv, result, deps = {}) {
  if (!validArgs(argv)) throw new Error("Unsupported host work operation");
  const location = receiptLocation(root, sessionId, true);
  const receipt = { root: location.root, sessionId, argv, issued_at: Date.now(), ...result };
  let content = JSON.stringify(receipt);
  if (Buffer.byteLength(content) > 65536) {
    if (argv[0] !== "chats" || !["status", "compare", "mrs"].includes(argv[1])) throw new Error("Host work result exceeds its byte budget");
    const key = crypto.createHash("sha256").update(JSON.stringify({ root: location.root, sessionId, argv })).update("\0").update(JSON.stringify(result)).digest("hex");
    const details = persistChatCoordinationReport({ target: location.root, id: `host-receipt-${key}`, report: result });
    let observed; try { observed = JSON.parse(result.lines.join("\n")); } catch { observed = {}; }
    if (!observed || typeof observed !== "object") observed = {};
    const summary = {
      status: typeof observed.status === "string" ? observed.status.slice(0, 128) : result.code === 0 ? "OBSERVED" : "FAILED",
      operation: argv.slice(0, 2).join(" "), observation_only: true,
      human_required: observed.human_required === true,
      ...(Array.isArray(observed.workspaces) ? { workspaces_count: observed.workspaces.length } : {}),
      ...(observed.files && Array.isArray(observed.files.left) && Array.isArray(observed.files.right) ? { changed_files_count: { left: observed.files.left.length, right: observed.files.right.length } } : {}),
      ...(Array.isArray(observed.overlaps) ? { overlaps_count: observed.overlaps.length } : {}),
      ...(Array.isArray(observed.dependency_risks) ? { dependency_risks_count: observed.dependency_risks.length } : {}),
      ...(Array.isArray(observed.merge_requests) ? { merge_requests_count: observed.merge_requests.length } : {}),
      ...details, details_content: "host-work-result",
      next_action: "Read the saved complete host-work result and its original code and lines; use the manifest reconstruction instructions for paged JSON. This is an observation, not delivery authority. Do not rerun the operation solely to recover its output."
    };
    receipt.lines = [JSON.stringify(summary)];
    content = JSON.stringify(receipt);
    if (Buffer.byteLength(content) > 65536) throw new Error("Host work summary exceeds its byte budget");
  }
  atomicHostFile(location.file, content, deps);
}
export function readHostWorkResult(root, sessionId, argv, now) {
  if (!sessionId || !validArgs(argv)) return null;
  if (now !== undefined && (!Number.isSafeInteger(now) || now < 0)) throw new Error("Invalid host work observation time");
  const location = receiptLocation(root, sessionId);
  for (let attempt = 0; attempt < 3; attempt++) {
    let fd;
    try {
      const before = fs.lstatSync(location.file);
      if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1 || before.size > 65536) throw new Error("Unsafe host work result");
      fd = fs.openSync(location.file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
      const stat = fs.fstatSync(fd), after = fs.lstatSync(location.file);
      if (!stat.isFile() || stat.size > 65536 || !after.isFile() || after.isSymbolicLink() || after.nlink !== 1 || after.size > 65536) throw new Error("Unsafe host work result");
      const matchesBefore = stat.dev === before.dev && stat.ino === before.ino;
      const matchesAfter = stat.dev === after.dev && stat.ino === after.ino;
      // Atomic writers can unlink the old regular file after it is opened.
      // Only that exact old inode may have zero links while we retry a fresh
      // safe named file. Hardlinks and unsafe path types never receive retries.
      const replacedOldDescriptor = stat.nlink === 0 && matchesBefore && (before.dev !== after.dev || before.ino !== after.ino);
      if (stat.nlink !== 1 && !replacedOldDescriptor) throw new Error("Unsafe host work result");
      if (!matchesBefore || !matchesAfter) {
        if (attempt < 2) continue;
        throw new Error("Host work result changed during atomic replacement; retry the existing receipt");
      }
      const receipt = JSON.parse(fs.readFileSync(fd, "utf8"));
      if (!receipt || typeof receipt !== "object" || Array.isArray(receipt) || !Number.isSafeInteger(receipt.issued_at) || receipt.issued_at < 0 || ![0, 1].includes(receipt.code) || !Array.isArray(receipt.lines) || !receipt.lines.every(line => typeof line === "string")) throw new Error("Invalid host work result");
      // Observe time after reading: another hook may have issued this receipt
      // while Git resolved its location, after the reader entered this call.
      const observedAt = now ?? Date.now();
      if (!Number.isSafeInteger(observedAt) || observedAt < 0) throw new Error("Invalid host work observation time");
      if (receipt.root !== location.root || receipt.sessionId !== sessionId || JSON.stringify(receipt.argv) !== JSON.stringify(argv) || observedAt < receipt.issued_at || observedAt - receipt.issued_at > 30000) return null;
      return receipt;
    } catch (error) { if (error.code === "ENOENT") return null; throw error; }
    finally { if (fd !== undefined) fs.closeSync(fd); }
  }
}

const JOB_RESULT_LIMIT = 2 * 1024 * 1024;
const JOB_TIMEOUT_MS = 10 * 60 * 1000;
const JOB_MAX_TIMEOUT_MS = 4 * 60 * 60 * 1000;
const digest = value => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function backgroundHostWork(argv) { return validArgs(argv) && argv[0] === "chats" && ["sync", "coordinate", "delivery"].includes(argv[1]); }
function ownedJson(file, limit = 65536) {
  const before = fs.lstatSync(file);
  if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1 || before.size > limit) throw new Error("Unsafe host coordination job file");
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const current = fs.fstatSync(fd), after = fs.lstatSync(file);
    if (!current.isFile() || current.nlink !== 1 || current.ino !== before.ino || current.dev !== before.dev || current.ino !== after.ino || current.dev !== after.dev || current.size > limit) throw new Error("Host coordination job file changed during inspection");
    return JSON.parse(fs.readFileSync(fd, "utf8"));
  } finally { fs.closeSync(fd); }
}
function atomicJobJson(file, value) {
  if (fs.existsSync(file)) ownedJson(file, JOB_RESULT_LIMIT);
  const content = JSON.stringify(value);
  if (Buffer.byteLength(content) > JOB_RESULT_LIMIT) throw new Error("Host coordination job output exceeded its bounded file budget");
  atomicHostFile(file, content);
}
function jobLocation({ root, adapter, sessionId, argv }, create = false) {
  if (!backgroundHostWork(argv) || !["codex", "claude"].includes(adapter)) throw new Error("Unsupported background coordination operation");
  const receipt = receiptLocation(root, sessionId, create);
  const identity = { root: receipt.root, adapter, sessionId, argv };
  const key = digest(identity);
  let directory = path.dirname(receipt.file);
  for (const part of ["jobs", key]) {
    directory = path.join(directory, part);
    try { const stat = fs.lstatSync(directory); if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Unsafe host coordination job directory"); }
    catch (error) {
      if (error.code !== "ENOENT" || !create) throw error;
      try { fs.mkdirSync(directory, { mode: 0o700 }); } catch (mkdirError) { if (mkdirError.code !== "EEXIST") throw mkdirError; }
      const stat = fs.lstatSync(directory); if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Unsafe host coordination job directory");
    }
  }
  return { identity, key, directory, state: path.join(directory, "state.json"), lock: path.join(directory, "launch.lock") };
}
function alive(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) return false;
  try { process.kill(pid, 0); return true; } catch (error) { if (error.code === "EPERM") return true; if (error.code === "ESRCH") return false; throw error; }
}
function workerGroupAlive(pid) {
  if (process.platform === "win32" || !Number.isSafeInteger(pid) || pid < 1) return false;
  // The executor owns this detached process group. Its pinned check can outlive
  // both the supervisor and group leader, so leader death alone cannot permit
  // another generation to execute against the same immutable preview.
  try { process.kill(-pid, 0); return true; } catch (error) { if (error.code === "EPERM") return true; if (error.code === "ESRCH") return false; throw error; }
}
function ownedWorkerGroup(state) {
  if (!workerGroupAlive(state.worker_pid)) return false;
  // PID/PGID numbers can eventually be reused. Require a current member of
  // the recorded group to carry this generation's inherited nonce before an
  // orphan poll can terminate it. Native environment text is never emitted.
  const processes = spawnSync("/bin/ps", ["-g", String(state.worker_pid), "-o", "pid=,pgid="], { encoding: "utf8", timeout: 1000, maxBuffer: 65536, shell: false });
  if (processes.error || processes.status !== 0) return false;
  const pids = processes.stdout.split(/\r?\n/).map(line => line.trim().split(/\s+/).map(Number)).filter(([pid, group]) => Number.isSafeInteger(pid) && pid > 0 && group === state.worker_pid).map(([pid]) => pid);
  if (!pids.length || pids.length > 256) return false;
  const inspection = spawnSync("/bin/ps", ["eww", "-p", pids.join(","), "-o", "command="], { encoding: "utf8", timeout: 1000, maxBuffer: 2 * 1024 * 1024, shell: false });
  return !inspection.error && inspection.status === 0 && new RegExp(`(?:^|\\s)AAK_HOST_COORDINATION_JOB_NONCE=${state.nonce}(?=\\s|$)`).test(inspection.stdout);
}
function jobState(location) {
  try {
    const state = ownedJson(location.state);
    if (state.key !== location.key || digest(state.identity) !== digest(location.identity) || !/^[a-f0-9-]{36}$/.test(state.nonce ?? "")) throw new Error("Host coordination job identity mismatch");
    return state;
  } catch (error) { if (error.code === "ENOENT") return null; throw error; }
}
function recordedJobRequest(location, state) {
  const request = ownedJson(path.join(location.directory, `${state.nonce}.request.json`));
  if (request.schema_version !== 1 || request.key !== location.key || request.nonce !== state.nonce || digest(request.identity) !== digest(location.identity)
    || !Number.isSafeInteger(request.requested_at) || request.requested_at < 0 || request.requested_at !== state.requested_at || request.requested_at > Date.now()
    || !Number.isInteger(request.timeout_ms) || request.timeout_ms < 1000 || request.timeout_ms > JOB_MAX_TIMEOUT_MS) throw new Error("Invalid recorded host coordination job budget");
  return request;
}
function runningResult(location, state, recovery = {}) {
  return { code: 0, lines: [JSON.stringify({ status: "RUNNING", operation: location.identity.argv.slice(0, 2).join(" "), job_id: `${location.key.slice(0, 16)}:${state?.nonce ?? "starting"}`, human_required: false, poll_after_ms: 1000, next_action: "Local coordination checks are running in the existing verification runtime. Poll the same operation after a short wait; continue independent work. No developer decision or additional coding agent is required.", ...recovery })] };
}
function completedResult(location, state, recovery = {}) {
  return { code: state.code ?? 1, lines: [JSON.stringify({ status: state.status === "OUTPUT_UNAVAILABLE" ? "OUTPUT_UNAVAILABLE" : "COMPLETED", operation: location.identity.argv.slice(0, 2).join(" "), job_id: `${location.key.slice(0, 16)}:${state.nonce}`, operation_exit_code: state.code ?? 1, observation_only: true, source_revalidation_required: true, human_required: false, ...(state.summary ? { result_summary: state.summary } : {}), ...(state.result_file ? { result_path: state.result_file } : {}), ...(state.log_file ? { log_path: state.log_file } : {}), next_action: state.status === "OUTPUT_UNAVAILABLE" ? "The operation may have finished but its saved output is unavailable. Restore local output storage and inspect the existing job; do not rerun an operation solely to recover its output." : "Read the saved operation result as an observation of that run. Revalidate current source and all delivery obligations before delivery. A later request starts a fresh coordination generation; no merge or remote authority is granted.", ...recovery })] };
}
function resultState(location, state, result) {
  if (result.key !== location.key || result.nonce !== state.nonce || ![0, 1].includes(result.code) || !Array.isArray(result.lines) && !result.output_details) throw new Error("Invalid saved host coordination result");
  let parsed; try { parsed = JSON.parse(result.lines?.[0]); } catch { parsed = {}; }
  const summary = result.summary ?? { ...(typeof parsed.status === "string" ? { reported_status: parsed.status.slice(0, 128) } : {}), ...(typeof parsed.details_path === "string" ? { details_path: parsed.details_path.slice(0, 4096) } : {}) };
  return { ...state, status: result.output_unavailable ? "OUTPUT_UNAVAILABLE" : "READY", code: result.code, summary, result_file: path.join(location.directory, `${state.nonce}.result.json`), completed_at: Date.now() };
}
function pruneJobGenerations(location, currentNonce) {
  const requests = fs.readdirSync(location.directory).filter(name => /^[a-f0-9-]{36}\.request\.json$/.test(name)).map(name => ({ name, stat: fs.lstatSync(path.join(location.directory, name)) }));
  if (requests.some(entry => !entry.stat.isFile() || entry.stat.isSymbolicLink() || entry.stat.nlink !== 1)) throw new Error("Unsafe retained host coordination generation");
  const retained = new Set([currentNonce, ...requests.sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs).slice(0, 3).map(entry => entry.name.slice(0, 36))]);
  for (const entry of requests) {
    const nonce = entry.name.slice(0, 36);
    if (retained.has(nonce)) continue;
    for (const suffix of ["request.json", "result.json", "log.json"]) {
      const file = path.join(location.directory, `${nonce}.${suffix}`);
      try { ownedJson(file, JOB_RESULT_LIMIT); fs.unlinkSync(file); } catch (error) { if (error.code !== "ENOENT") throw error; }
    }
  }
}

/** Called only by trusted host hooks. This launches a fixed verification runtime,
 * never a model, arbitrary command, policy installer or remote delivery action. */
export async function runHostWorkJob({ root, adapter, sessionId, argv }) {
  const { inspectChatSession } = await import("./chat-session.mjs");
  const { controlMutation } = await import("./managed-control.mjs");
  root = fs.realpathSync.native(root);
  const session = inspectChatSession({ target: root, adapter, sessionId });
  if (!session?.task_id || session.status === "INTERRUPTED" || ![session.root, session.execution_root].filter(Boolean).some(value => sameFilesystemPath(value, root))) throw new Error("Background coordination requires this host's registered, resumed task workspace");
  const location = jobLocation({ root, adapter, sessionId, argv }, true);
  let timeoutMs = JOB_TIMEOUT_MS;
  try {
    const { validateVerificationPolicy } = await import("./verification.mjs");
    const policy = validateVerificationPolicy(ownedJson(path.join(location.identity.root, ".ai/verification.json"), JOB_RESULT_LIMIT));
    const pipelineMs = policy.checks.reduce((sum, check) => sum + check.timeout_ms, 120000);
    timeoutMs = Math.max(1000, Math.min(pipelineMs, policy.runner?.max_total_ms ?? JOB_MAX_TIMEOUT_MS, JOB_MAX_TIMEOUT_MS));
  } catch { /* Execution still validates the pinned policy and reports setup/drift. */ }
  // The same cross-process SQLite transaction already used by task ownership
  // serializes first launch, live polling, dead-owner recovery and ready consume.
  // Filesystem timestamps never permit stealing a live owner.
  return controlMutation(location.identity.root, () => {
    let previous = jobState(location);
    let groupAlive = previous && workerGroupAlive(previous.worker_pid);
    let recovery;
    if (groupAlive && !alive(previous.pid) && !previous.group_cleanup_requested_at) {
      const request = recordedJobRequest(location, previous);
      const expired = Date.now() >= request.requested_at + request.timeout_ms;
      if (expired && !ownedWorkerGroup(previous)) {
        recovery = { reason_code: "GROUP_OWNERSHIP_UNVERIFIED", poll_after_ms: null, observation_only: true, next_action: "The previous local verification group exceeded its time budget, but this host cannot prove its current ownership. Inspect and recover the existing local job or restore native process inspection before retrying; continue unrelated work. Its processes were preserved and no new generation was launched. No developer decision is required unless host recovery needs additional permission." };
      } else if (expired) {
        // The protected generation and its recorded executor group still own
        // these descendants. A dead supervisor cannot leave them unbounded.
        try { process.kill(-previous.worker_pid, "SIGKILL"); } catch (error) { if (error.code !== "ESRCH") throw error; }
        const result = { key: location.key, nonce: previous.nonce, code: 1, observation_only: true, lines: [JSON.stringify({ status: "TIME_BUDGET_EXHAUSTED", human_required: false, observation_only: true, next_action: "The expired local verification group was stopped. Preserve its existing evidence and retry current coordination after cleanup; no developer decision is required." })] };
        if (previous.status === "RUNNING") atomicJobJson(path.join(location.directory, `${previous.nonce}.result.json`), result);
        previous = { ...previous, status: previous.status === "OUTPUT_UNAVAILABLE" ? "OUTPUT_UNAVAILABLE" : "READY", code: 1, summary: { ...(previous.summary ?? {}), reported_status: previous.status === "OUTPUT_UNAVAILABLE" ? "OUTPUT_UNAVAILABLE" : "TIME_BUDGET_EXHAUSTED", cleanup_reason: "TIME_BUDGET_EXHAUSTED" }, group_cleanup_requested_at: Date.now(), completed_at: Date.now(), ...(previous.status === "RUNNING" ? { result_file: path.join(location.directory, `${previous.nonce}.result.json`) } : {}) };
        atomicJobJson(location.state, previous);
        groupAlive = workerGroupAlive(previous.worker_pid);
      }
    }
    const executionAlive = previous && (alive(previous.pid) || alive(previous.worker_pid) || groupAlive);
    if (previous?.status === "RUNNING" && executionAlive) return runningResult(location, previous, recovery);
    if (previous?.status === "RUNNING") {
      // A crash after saving the result but before publishing READY must never
      // repeat completed work solely to recover its output.
      try {
        previous = resultState(location, previous, ownedJson(path.join(location.directory, `${previous.nonce}.result.json`), JOB_RESULT_LIMIT));
        atomicJobJson(location.state, previous);
      } catch (error) { if (error.code !== "ENOENT") throw error; }
    }
    if (previous?.status === "OUTPUT_UNAVAILABLE") return completedResult(location, previous, recovery);
    if (previous?.status === "READY") {
      atomicJobJson(location.state, { ...previous, status: "CONSUMED" });
      return completedResult(location, previous, recovery);
    }
    // READY is observable once, but consuming an observation never authorizes
    // another generation while inherited children of that run still execute.
    if (previous?.status === "CONSUMED" && executionAlive) return runningResult(location, previous, recovery);
    const nonce = crypto.randomUUID();
    const requestFile = path.join(location.directory, `${nonce}.request.json`);
    const request = { schema_version: 1, key: location.key, identity: location.identity, nonce, requested_at: Date.now(), timeout_ms: timeoutMs };
    atomicJobJson(requestFile, request);
    pruneJobGenerations(location, nonce);
    const state = { key: location.key, identity: location.identity, nonce, status: "RUNNING", pid: null, requested_at: request.requested_at };
    atomicJobJson(location.state, state);
    const child = spawn(process.execPath, [fileURLToPath(new URL("./host-work-job.mjs", import.meta.url)), requestFile, nonce], { cwd: location.identity.root, env: { ...process.env, AAK_HOST_ADAPTER: adapter, AAK_HOST_SESSION_ID: sessionId, AAK_HOST_WORK_BRIDGE: "1", AAK_HOST_COORDINATION_JOB_NONCE: nonce }, detached: true, stdio: "ignore", windowsHide: true });
    child.on("error", () => { /* A confirmed dead PID is retried by the next poll. */ });
    atomicJobJson(location.state, { ...state, pid: child.pid ?? null });
    child.unref();
    return runningResult(location, { ...state, pid: child.pid });
  });
}

export async function executeHostWorkJob(requestFile, nonce, execute = false) {
  const request = ownedJson(requestFile);
  const location = jobLocation(request.identity);
  if (request.schema_version !== 1 || request.key !== location.key || request.nonce !== nonce || requestFile !== path.join(location.directory, `${nonce}.request.json`) || !Number.isInteger(request.timeout_ms) || request.timeout_ms < 1000 || request.timeout_ms > JOB_MAX_TIMEOUT_MS) throw new Error("Invalid host coordination job request");
  const current = jobState(location);
  if (current?.nonce !== nonce || current.status !== "RUNNING") throw new Error("Host coordination job generation is no longer active");
  const resultFile = path.join(location.directory, `${nonce}.result.json`);
  const logFile = path.join(location.directory, `${nonce}.log.json`);
  const { sanitizeOutput } = await import("./context-output.mjs");
  if (execute) {
    const { controlMutation } = await import("./managed-control.mjs");
    controlMutation(request.identity.root, () => {
      const state = jobState(location);
      if (state.nonce !== nonce || state.status !== "RUNNING" || state.pid !== process.ppid || !alive(state.pid)) throw new Error("Host coordination executor lost its generation owner");
      atomicJobJson(location.state, { ...state, worker_pid: process.pid });
    });
    const { inspectChatSession } = await import("./chat-session.mjs");
    const session = inspectChatSession({ target: request.identity.root, adapter: request.identity.adapter, sessionId: request.identity.sessionId });
    if (!session || ![session.root, session.execution_root].filter(Boolean).some(value => sameFilesystemPath(value, request.identity.root))) throw new Error("Host coordination session changed before execution");
    process.chdir(request.identity.root);
    process.env.AAK_HOST_ADAPTER = request.identity.adapter; process.env.AAK_HOST_SESSION_ID = request.identity.sessionId; process.env.AAK_HOST_WORK_BRIDGE = "1";
    delete process.env.AAK_SUPERVISOR_TOKEN;
    const { main } = await import("./cli.mjs");
    const lines = []; let bytes = 0, code, overflow = false;
    const capture = value => {
      let observed = String(value);
      try { observed = JSON.stringify(sanitizeOutput(JSON.parse(observed))); } catch { observed = sanitizeOutput(observed); }
      bytes += Buffer.byteLength(observed);
      if (bytes > 127 * 1024 * 1024) { overflow = true; throw new Error("Host coordination result exceeded the 128 MiB observation budget; preserve existing check receipts rather than repeating the operation"); }
      lines.push(observed);
    };
    try { code = await main(request.identity.argv, { log: capture, error: capture }, { chatDeadline: request.requested_at + request.timeout_ms }); }
    catch (error) { code = 1; lines.push(JSON.stringify({ status: "FAILED", reason: sanitizeOutput(error.message) })); }
    let result = { key: location.key, nonce, code: code === 0 ? 0 : 1, lines, observation_only: true, ...(overflow ? { output_unavailable: true } : {}) };
    try {
      if (Buffer.byteLength(JSON.stringify(result)) > JOB_RESULT_LIMIT) {
        const { persistChatCoordinationReport } = await import("./chat-coordination-report.mjs");
        const details = persistChatCoordinationReport({ target: request.identity.root, id: `host-job-${nonce}`, report: result });
        let parsed; try { parsed = JSON.parse(lines[0]); } catch { parsed = {}; }
        result = { key: location.key, nonce, code: result.code, observation_only: true, output_details: details, summary: { ...(typeof parsed.status === "string" ? { reported_status: parsed.status.slice(0, 128) } : {}), details_path: details.details_path, details_format: details.details_format }, ...(overflow ? { output_unavailable: true } : {}) };
      }
      atomicJobJson(resultFile, result);
      controlMutation(request.identity.root, () => { const state = jobState(location); if (state.nonce === nonce && state.status === "RUNNING" && state.worker_pid === process.pid) atomicJobJson(location.state, resultState(location, state, result)); });
    } catch (error) {
      // An explicit output failure is sticky. Polling must report it, not run
      // the completed checks again in an attempt to recover their output.
      controlMutation(request.identity.root, () => {
        const state = jobState(location);
        if (state.nonce === nonce && state.worker_pid === process.pid) atomicJobJson(location.state, { ...state, status: "OUTPUT_UNAVAILABLE", code: 1, summary: { reported_status: "OUTPUT_UNAVAILABLE", reason: sanitizeOutput(error.message).slice(0, 1000) }, completed_at: Date.now() });
      });
      return 1;
    }
    return code === 0 ? 0 : 1;
  }
  // The parent publishes our PID before we execute. This prevents a second poll
  // from mistaking the small detached-process startup window for a dead job.
  for (let attempt = 0; attempt < 100 && jobState(location)?.pid !== process.pid; attempt++) await new Promise(resolve => setTimeout(resolve, 10));
  if (jobState(location)?.pid !== process.pid) throw new Error("Host coordination job launch handshake failed");
  const worker = spawnSync(process.execPath, [fileURLToPath(new URL("./host-work-job.mjs", import.meta.url)), "--execute", requestFile, nonce], { cwd: request.identity.root, env: { ...process.env, AAK_HOST_ADAPTER: request.identity.adapter, AAK_HOST_SESSION_ID: request.identity.sessionId, AAK_HOST_WORK_BRIDGE: "1" }, encoding: "utf8", timeout: request.timeout_ms, killSignal: "SIGKILL", maxBuffer: 65536, windowsHide: true, detached: process.platform !== "win32", shell: false });
  // Even a normally returned executor may have inherited descendants from a
  // timed-out npm/test command. Close its established group before refreshing.
  if (process.platform !== "win32" || worker.error || worker.signal) {
    try {
      if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(worker.pid), "/T", "/F"], { timeout: 5000, windowsHide: true, stdio: "ignore" });
      else if (worker.pid) process.kill(-worker.pid, "SIGKILL");
    } catch (error) { if (error.code !== "ESRCH") throw error; }
  }
  const observedLog = sanitizeOutput(String(worker.stderr ?? "") + String(worker.stdout ?? "")).slice(0, 65536);
  let terminal;
  try {
    if (observedLog) atomicJobJson(logFile, { observation_only: true, text: observedLog });
    const result = ownedJson(resultFile, JOB_RESULT_LIMIT);
    terminal = { ...resultState(location, jobState(location), result), ...(observedLog ? { log_file: logFile } : {}) };
  } catch (error) {
    terminal = { ...jobState(location), status: worker.error?.code === "ETIMEDOUT" || worker.signal ? "READY" : "OUTPUT_UNAVAILABLE", code: 1, summary: { reported_status: worker.error?.code === "ETIMEDOUT" ? "TIME_BUDGET_EXHAUSTED" : "OUTPUT_UNAVAILABLE", reason: sanitizeOutput(error.message).slice(0, 1000) }, ...(observedLog ? { log_file: logFile } : {}), completed_at: Date.now() };
  }
  const { controlMutation } = await import("./managed-control.mjs");
  controlMutation(request.identity.root, () => { const state = jobState(location); if (state?.nonce === nonce && state.status === "RUNNING") atomicJobJson(location.state, terminal); });
  return terminal.code;
}
