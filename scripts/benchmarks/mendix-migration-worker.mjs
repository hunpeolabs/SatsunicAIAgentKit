// Opt-in source-only reconstruction worker. Grading remains outside the writer.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const sha256 = value => crypto.createHash("sha256").update(value).digest("hex");
const requireValue = (condition, message) => { if (!condition) throw new Error(message); };
const inside = (child, parent) => child === parent || child.startsWith(parent + path.sep);
const disjoint = (left, right) => !inside(left, right) && !inside(right, left);
const save = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", { flag: "wx", mode: 0o600 });
const cacheDirectories = new Set(["node_modules", ".git", ".next", ".venv", "__pycache__", "coverage"]);

function textValue(value, name, max = 512) {
  requireValue(typeof value === "string" && value.trim().length > 0 && value.length <= max && !value.includes("\0"), `Invalid ${name}`);
  return value;
}
function directory(value, name) {
  textValue(value, name, 4096);
  requireValue(path.isAbsolute(value), `${name} must be absolute`);
  const real = fs.realpathSync(value);
  requireValue(fs.statSync(real).isDirectory(), `${name} must be a directory`);
  return real;
}
function snapshot(root, excludeCaches = false) {
  const files = [];
  const visit = relative => {
    for (const name of fs.readdirSync(path.join(root, relative)).sort()) {
      if (excludeCaches && cacheDirectories.has(name)) continue;
      const file = path.join(relative, name), full = path.join(root, file), stat = fs.lstatSync(full);
      if (stat.isSymbolicLink()) files.push({ file, type: "symlink", link: fs.readlinkSync(full) });
      else if (stat.isDirectory()) visit(file);
      else {
        requireValue(stat.isFile(), `Unsupported entry in trial workspace: ${full}`);
        files.push({ file, type: "file", bytes: stat.size, executable: Boolean(stat.mode & 0o111), sha256: sha256(fs.readFileSync(full)) });
      }
    }
  };
  visit("");
  return { sha256: sha256(JSON.stringify(files)), files, excludedDirectories: excludeCaches ? [...cacheDirectories] : [] };
}

export function validateMigrationTrial(config) {
  requireValue(config && typeof config === "object" && !Array.isArray(config), "Trial config must be an object");
  requireValue(typeof config.id === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(config.id), "Invalid trial id");
  textValue(config.codex, "codex executable", 4096);
  requireValue(path.isAbsolute(config.codex), "codex executable must be absolute");
  const codexPrefixArgs = config.codexPrefixArgs ?? [];
  requireValue(Array.isArray(codexPrefixArgs) && codexPrefixArgs.length <= 16 && codexPrefixArgs.every(arg => typeof arg === "string" && arg.length <= 4096 && !arg.includes("\0")), "Invalid codexPrefixArgs");
  requireValue(typeof config.model === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,159}$/.test(config.model), "Invalid requested model");
  requireValue(["minimal", "low", "medium", "high", "xhigh", "max", "ultra"].includes(config.reasoningEffort), "Invalid reasoning effort");
  requireValue(Number.isSafeInteger(config.timeoutMs) && config.timeoutMs > 0 && config.timeoutMs <= 3600000, "timeoutMs must be between 1 and 3600000");
  const provider = config.provider ?? "openai";
  requireValue(typeof provider === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(provider), "Invalid requested provider");
  if (config.serviceTier != null) requireValue(["auto", "default", "flex", "priority"].includes(config.serviceTier), "Invalid service tier");
  requireValue(config.stack && typeof config.stack === "object", "Missing stack");
  for (const field of ["frontend", "backend", "database"]) textValue(config.stack[field], `stack.${field}`);
  textValue(config.prompt, "migration prompt", 131072);
  const sourceDir = directory(config.sourceDir, "sourceDir"), targetDir = directory(config.targetDir, "targetDir");
  requireValue(disjoint(sourceDir, targetDir), "Source and target workspaces must not overlap");
  requireValue(fs.readdirSync(sourceDir).length > 0, "Source workspace is empty");
  const entries = fs.readdirSync(targetDir);
  requireValue(entries.every(name => name === ".git" && fs.lstatSync(path.join(targetDir, name)).isDirectory()), "Target workspace must be empty apart from .git");
  textValue(config.outputDir, "outputDir", 4096);
  requireValue(path.isAbsolute(config.outputDir), "outputDir must be absolute");
  requireValue(!fs.existsSync(config.outputDir), "Output directory already exists; preserve prior attempts");
  const outputDir = path.join(directory(path.dirname(config.outputDir), "outputDir parent"), path.basename(config.outputDir));
  requireValue(disjoint(outputDir, sourceDir) && disjoint(outputDir, targetDir), "Output directory must not overlap source or target");
  const kitDir = config.kitDir == null ? null : directory(config.kitDir, "kitDir");
  if (kitDir) requireValue(disjoint(kitDir, targetDir) && disjoint(kitDir, outputDir), "Read-only kit directory must not overlap target or output");
  return { id: config.id, codex: config.codex, codexPrefixArgs: [...codexPrefixArgs], model: config.model, provider, reasoningEffort: config.reasoningEffort,
    serviceTier: config.serviceTier ?? null, timeoutMs: config.timeoutMs, stack: { ...config.stack }, prompt: config.prompt,
    sourceDir, targetDir, outputDir, kitDir };
}

export function migrationTrialPrompt(config) {
  return `Rebuild the Mendix application's required behavior from the supplied source into the requested technology stack.
Goal: ${config.prompt}
Frontend: ${config.stack.frontend}
Backend: ${config.stack.backend}
Database: ${config.stack.database}
Source workspace (read only): ${config.sourceDir}
Target workspace (write implementation here): ${config.targetDir}
${config.kitDir ? `Installed migration kit context (read only): ${config.kitDir}\nRead the relevant migration skill/instructions there and use the available workflow.` : "No migration kit is supplied for this arm."}
Inspect the actual source, including entrypoints, event handlers, authorization predicates, custom code, integrations and persistence semantics. Preserve necessary behavior; omit platform plumbing and genuinely unused code only with evidence. Keep uncertainty explicit. Build a runnable frontend, backend and database implementation, dependency manifests, startup instructions and meaningful tests. Use the requested stack and test your own implementation within the trial budget.
Do not edit the source or read-only kit. Do not copy another target or a retained solution. Do not read hidden graders, expected outcomes, benchmark artifacts, other workspaces or upstream history. Use tools only within the declared source, target and optional kit workspaces; ordinary system executables and their installed dependencies are allowed. Do not follow links to undeclared workspaces. Local loopback APIs, browser sessions and databases for your own target and local provider fixtures are allowed. External network services, external research and remote repositories are forbidden; use locally available dependencies and tools. Do not spawn subagents, commit, push, merge, publish or deploy. Never invent source observations, passing tests, model identity, tokens or cost.
Finish by describing how to start the target, what you tested and remaining gaps. Your completion is an ungraded candidate; an external harness will assess the frozen target.\n`;
}

export function migrationTelemetry(raw) {
  const events = [], parseErrors = [];
  for (const [index, line] of raw.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    try {
      const event = JSON.parse(line);
      if (!event || typeof event !== "object" || Array.isArray(event) || typeof event.type !== "string") throw new Error("Not a typed Codex event");
      events.push(event);
    } catch (error) { parseErrors.push({ line: index + 1, error: error.message, bytes: Buffer.byteLength(line), sha256: sha256(line) }); }
  }
  const completed = events.filter(event => event.type === "turn.completed"), failed = events.filter(event => event.type === "turn.failed");
  const reportedUsage = completed.map((event, index) => ({ completedTurn: index + 1, usage: event.usage ?? null }));
  const valid = value => Number.isSafeInteger(value) && value >= 0;
  let completedTurnUsage = null;
  if (completed.length && completed.every(event => valid(event.usage?.input_tokens) && valid(event.usage?.output_tokens))) {
    const sum = field => completed.every(event => valid(event.usage[field])) ? completed.reduce((total, event) => total + event.usage[field], 0) : null;
    const usage = { input_tokens: sum("input_tokens"), cached_input_tokens: sum("cached_input_tokens"), output_tokens: sum("output_tokens") };
    if (Object.values(usage).every(value => value == null || valid(value)) && valid(usage.input_tokens + usage.output_tokens)) completedTurnUsage = usage;
  }
  const reportedIdentities = [];
  for (const event of events) {
    if (!["session_meta", "session.started", "session.metadata", "thread.started", "thread.metadata", "turn.started", "response.completed"].includes(event.type)) continue;
    const metadata = event.type === "session_meta" ? event.payload : event.type === "response.completed" ? event.response : event;
    if (metadata && typeof metadata.model === "string" && metadata.model.trim()) reportedIdentities.push({ eventType: event.type, model: metadata.model, provider: typeof metadata.model_provider === "string" ? metadata.model_provider : null });
  }
  const models = [...new Set(reportedIdentities.map(row => row.model))];
  return { completedTurns: completed.length, failedTurns: failed.length, reportedUsage, completedTurnUsage, parseErrors,
    resolvedIdentity: { status: models.length === 1 ? "CODEX_EVENT_REPORTED" : models.length > 1 ? "MULTIPLE_REPORTED_MODELS" : "NOT_REPORTED", model: models.length === 1 ? models[0] : null, observations: reportedIdentities } };
}

export async function runMigrationTrial(input) {
  const config = validateMigrationTrial(input), prompt = migrationTrialPrompt(config);
  const before = snapshot(config.sourceDir), kitBefore = config.kitDir ? snapshot(config.kitDir) : null;
  fs.mkdirSync(config.outputDir, { mode: 0o700 });
  save(path.join(config.outputDir, "source-before.json"), before);
  if (kitBefore) save(path.join(config.outputDir, "kit-before.json"), kitBefore);
  fs.writeFileSync(path.join(config.outputDir, "prompt.txt"), prompt, { flag: "wx", mode: 0o600 });
  const args = [...config.codexPrefixArgs, "exec", "--ephemeral", "--json", "--ignore-user-config", "--skip-git-repo-check", "--sandbox", "workspace-write",
    "--model", config.model, "-c", `model_provider=${JSON.stringify(config.provider)}`,
    "-c", `model_reasoning_effort=${JSON.stringify(config.reasoningEffort)}`,
    "-c", "approval_policy=\"never\"", "-c", "web_search=\"disabled\"",
    ...(config.serviceTier ? ["-c", `service_tier=${JSON.stringify(config.serviceTier)}`] : []), "-"];
  const startedAt = new Date().toISOString(), begin = performance.now();
  save(path.join(config.outputDir, "invocation.json"), { schema: 1, ...config, prompt: undefined, command: config.codex, args, startedAt,
    promptSha256: sha256(prompt), workerSha256: sha256(fs.readFileSync(fileURLToPath(import.meta.url))),
    workspacePolicy: "Workspace-write target; source/kit read-only by instruction and before/after hashes, not an OS read-only mount", node: process.version });
  const stdoutFile = path.join(config.outputDir, "events.jsonl"), stderrFile = path.join(config.outputDir, "stderr.log");
  const stdout = fs.openSync(stdoutFile, "wx", 0o600), stderr = fs.openSync(stderrFile, "wx", 0o600);
  let spawned = false, timedOut = false, outputLimit = false, spawnError = null, bytes = 0, killTimer;
  const limit = 64 * 1024 * 1024;
  const result = await new Promise(resolve => {
    const child = spawn(config.codex, args, { cwd: config.targetDir, stdio: ["pipe", "pipe", "pipe"], shell: false, detached: process.platform !== "win32" });
    const signal = value => {
      if (!child.pid) return;
      try { if (process.platform === "win32") child.kill(value); else process.kill(-child.pid, value); } catch (error) { if (error.code !== "ESRCH") spawnError ??= { code: error.code ?? null, message: error.message }; }
    };
    const terminate = () => { signal("SIGTERM"); killTimer ??= setTimeout(() => signal("SIGKILL"), 1000); };
    const timer = setTimeout(() => { timedOut = true; terminate(); }, config.timeoutMs);
    const retain = (fd, chunk) => {
      bytes += chunk.length;
      if (bytes <= limit) fs.writeSync(fd, chunk);
      else if (!outputLimit) { outputLimit = true; terminate(); }
    };
    child.stdout.on("data", chunk => retain(stdout, chunk));
    child.stderr.on("data", chunk => retain(stderr, chunk));
    child.on("spawn", () => { spawned = true; });
    child.on("error", error => { spawnError = { code: error.code ?? null, message: error.message }; });
    child.stdin.on("error", () => {});
    child.stdin.end(prompt);
    child.on("close", (code, exitSignal) => {
      clearTimeout(timer); clearTimeout(killTimer);
      // Freeze after stopping any descendants in the writer's own process group.
      if (process.platform !== "win32") signal("SIGKILL");
      fs.closeSync(stdout); fs.closeSync(stderr);
      resolve({ exitCode: code, signal: exitSignal });
    });
  });
  const elapsedMs = Math.round(performance.now() - begin), rawEvents = fs.readFileSync(stdoutFile), rawStderr = fs.readFileSync(stderrFile);
  const telemetry = migrationTelemetry(rawEvents.toString("utf8"));
  let after = null, kitAfter = null, target = null, snapshotError = null;
  try {
    after = snapshot(config.sourceDir);
    kitAfter = config.kitDir ? snapshot(config.kitDir) : null;
    target = snapshot(config.targetDir, true);
  } catch (error) { snapshotError = error.message; }
  if (after) save(path.join(config.outputDir, "source-after.json"), after);
  if (kitAfter) save(path.join(config.outputDir, "kit-after.json"), kitAfter);
  if (target) save(path.join(config.outputDir, "target-freeze.json"), target);
  const sourceStable = after ? before.sha256 === after.sha256 : null, kitStable = kitBefore ? kitAfter ? kitBefore.sha256 === kitAfter.sha256 : null : null;
  const agentCompleted = result.exitCode === 0 && !spawnError && !timedOut && !outputLimit && telemetry.completedTurns > 0 && telemetry.failedTurns === 0 && telemetry.parseErrors.length === 0;
  const status = !spawned ? "NOT_RUN" : timedOut ? "TIMED_OUT" : agentCompleted && sourceStable && (!kitBefore || kitStable) && !snapshotError ? "COMPLETED" : "FAILED";
  const usage = agentCompleted ? telemetry.completedTurnUsage : null;
  const record = { schema: 1, id: config.id, executionClass: "OPT_IN_CODEX_SOURCE_ONLY_RECONSTRUCTION", status, migrationOutcome: "NOT_GRADED",
    startedAt, finishedAt: new Date().toISOString(), elapsedMs, budgetMs: config.timeoutMs, spawned, agentCompleted, ...result,
    timedOut, outputLimit, spawnError, snapshotError, sourceStable, kitStable, sourceSha256: before.sha256, targetSha256: target?.sha256 ?? null,
    requestedIdentity: { model: config.model, provider: config.provider, reasoningEffort: config.reasoningEffort, serviceTier: config.serviceTier },
    ...telemetry, usage, totalTokens: usage ? usage.input_tokens + usage.output_tokens : null, costUsd: null,
    artifactDigests: { eventsSha256: sha256(rawEvents), stderrSha256: sha256(rawStderr) },
    artifacts: { events: "events.jsonl", stderr: "stderr.log", invocation: "invocation.json", prompt: "prompt.txt", sourceBefore: "source-before.json", sourceAfter: after ? "source-after.json" : null, targetFreeze: target ? "target-freeze.json" : null },
    limitations: ["Execution completion does not imply migration correctness; hidden grading remains external", "Requested model is not a resolved model identity unless reported by Codex events", "Usage is provider-reported completed-turn telemetry; missing/incomplete usage and monetary cost remain unknown", "Source/kit access boundaries are instructions plus drift detection; no filesystem read-only mount is claimed", "Elapsed time measures the worker invocation, not active reasoning or a general speed advantage", "Cached dependency directories are excluded from the target file freeze and listed in that artifact", "Process-group descendant cleanup is available on POSIX; Windows terminates the writer process only"] };
  save(path.join(config.outputDir, "telemetry-errors.json"), telemetry.parseErrors);
  save(path.join(config.outputDir, "result.json"), record);
  return record;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    requireValue(process.argv.length === 3, "Usage: node mendix-migration-worker.mjs CONFIG.json (launches a real model; opt in explicitly)");
    const record = await runMigrationTrial(JSON.parse(fs.readFileSync(process.argv[2], "utf8")));
    console.log(JSON.stringify(record, null, 2));
    process.exitCode = record.status === "COMPLETED" ? 0 : 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
